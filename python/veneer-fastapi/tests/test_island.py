"""`await veneer_fastapi.island(request, name, props)` and the Jinja global `veneer_island`, with
the TestClient of FastAPI and the fake sidecar of conftest.py.
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

import jinja2
import pytest
from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse
from fastapi.templating import Jinja2Templates
from fastapi.testclient import TestClient
from markupsafe import Markup

import veneer_fastapi
from veneer_fastapi import Config, RenderError, Unavailable

TEMPLATES = Path(__file__).resolve().parent / "templates"
PROPS = {"post": {"title": "From FastAPI", "tags": ["a", "b"]}}
PROPS_SCRIPT = (
    '<script type="application/json" data-veneer-props>'
    '{"post":{"title":"From FastAPI","tags":["a","b"]}}</script>'
)
#: The markup that the sidecar sends.
HTML = (
    f'<div data-veneer-island="PostCard">{PROPS_SCRIPT}'
    "<div data-veneer-root><article><h1>From FastAPI</h1></article></div></div>"
)
#: The markup of the fallback: the same props, and an empty body.
FALLBACK = f'<div data-veneer-island="PostCard">{PROPS_SCRIPT}<div data-veneer-root></div></div>'


def island_app(
    app_config: Config, name: str = "PostCard", props: Any = PROPS, **options: Any
) -> Any:
    """An app with one route that writes one island in a `<main>` element. `options` are the
    keyword arguments of `island()`.
    """
    app = FastAPI()
    app.state.veneer = app_config
    seen: list[Any] = []

    @app.get("/")
    async def page(request: Request) -> HTMLResponse:
        markup = await veneer_fastapi.island(request, name, props, **options)
        seen.append(markup)
        return HTMLResponse(f"<main>{markup}</main>")

    app.state.seen = seen
    return app


def get(app: FastAPI, url: str = "/", **headers: str) -> Any:
    with TestClient(app) as client:
        return client.get(url, headers=headers)


@pytest.fixture
def config(sidecar):
    return Config(sidecar_url=sidecar.url, timeout=1)


@pytest.fixture
def down(refused_url):
    return Config(sidecar_url=refused_url)


def assert_fallback_warning(caplog):
    [record] = caplog.records
    assert record.levelno == logging.WARNING
    assert record.name == "veneer_fastapi"
    assert "The island PostCard renders in the browser" in record.getMessage()


def test_island_gives_the_markup_of_the_sidecar_as_markup(config, sidecar):
    sidecar.answer_json(200, {"status": 200, "html": HTML})
    app = island_app(config)
    assert get(app).text == f"<main>{HTML}</main>"
    [markup] = app.state.seen
    assert isinstance(markup, Markup)


def test_island_sends_the_name_the_props_and_the_forward_headers(config, sidecar):
    sidecar.answer_json(200, {"status": 200, "html": HTML})
    get(island_app(config), "/", **{"accept-language": "fr-CA", "cookie": "sessionid=secret"})
    [received] = sidecar.requests
    assert received.path == "/island"
    assert received.json() == {
        "name": "PostCard",
        "props": PROPS,
        "headers": {"accept-language": "fr-CA"},
    }


def test_island_no_props_sends_an_empty_object(config, sidecar):
    sidecar.answer_json(200, {"status": 200, "html": HTML})
    get(island_app(config, props=None))
    assert sidecar.requests[0].json()["props"] == {}


def test_island_an_unknown_island_raises_a_render_error(config, sidecar):
    sidecar.answer_json(404, {"error": "no island Nope"})
    with pytest.raises(RenderError, match="no island Nope") as raised:
        get(island_app(config, "Nope"))
    assert raised.value.status == 404


def test_island_fallback_on_a_500(config, sidecar, caplog):
    sidecar.answer_json(500, {"error": "the render failed"})
    with caplog.at_level(logging.WARNING, logger="veneer_fastapi"):
        assert get(island_app(config)).text == f"<main>{FALLBACK}</main>"
    assert_fallback_warning(caplog)


def test_island_fallback_when_the_connection_is_refused(down, caplog):
    with caplog.at_level(logging.WARNING, logger="veneer_fastapi"):
        assert get(island_app(down)).text == f"<main>{FALLBACK}</main>"
    assert_fallback_warning(caplog)


def test_island_without_fallback_unavailable_goes_up(refused_url):
    with pytest.raises(Unavailable):
        get(island_app(Config(sidecar_url=refused_url, fallback=False)))


def test_island_an_invalid_name_is_an_error_and_sends_no_request(config, sidecar):
    with pytest.raises(ValueError, match="'Post Card'"):
        get(island_app(config, "Post Card"))
    assert sidecar.requests == []


def test_island_props_that_are_not_an_object_are_an_error(config, sidecar):
    with pytest.raises(TypeError):
        get(island_app(config, props=["post"]))
    assert sidecar.requests == []


def test_island_the_config_argument_replaces_the_config_of_the_app(down, sidecar):
    sidecar.answer_json(200, {"status": 200, "html": HTML})
    app = island_app(down, config=Config(sidecar_url=sidecar.url))
    assert get(app).text == f"<main>{HTML}</main>"


def template_app(config: Config, templates: Jinja2Templates, sync_route: bool = False) -> Any:
    """An app that renders tests/templates/post.html with `TemplateResponse`."""
    app = FastAPI()
    app.state.veneer = config
    veneer_fastapi.install(templates)
    context = {"title": "<From FastAPI>", "props": PROPS}

    if sync_route:

        @app.get("/")
        def page(request: Request) -> Any:
            return templates.TemplateResponse(request, "post.html", context)

    else:

        @app.get("/")
        async def page(request: Request) -> Any:
            return templates.TemplateResponse(request, "post.html", context)

    return app


@pytest.mark.parametrize("sync_route", [False, True], ids=["async route", "sync route"])
def test_the_jinja_global_writes_the_markup_of_the_sidecar(config, sidecar, sync_route):
    sidecar.answer_json(200, {"status": 200, "html": HTML})
    templates = Jinja2Templates(directory=TEMPLATES)
    response = get(template_app(config, templates, sync_route), "/", **{"accept-language": "fr"})
    assert response.text == f"<h1>&lt;From FastAPI&gt;</h1>\n<main>{HTML}</main>"
    assert sidecar.requests[0].json() == {
        "name": "PostCard",
        "props": PROPS,
        "headers": {"accept-language": "fr"},
    }


def test_the_jinja_global_fallback(down, caplog):
    templates = Jinja2Templates(directory=TEMPLATES)
    with caplog.at_level(logging.WARNING, logger="veneer_fastapi"):
        response = get(template_app(down, templates))
    assert response.text == f"<h1>&lt;From FastAPI&gt;</h1>\n<main>{FALLBACK}</main>"
    assert_fallback_warning(caplog)


def test_the_jinja_global_raises_a_render_error(config, sidecar):
    sidecar.answer_json(404, {"error": "no island PostCard"})
    templates = Jinja2Templates(directory=TEMPLATES)
    with pytest.raises(RenderError, match="no island PostCard"):
        get(template_app(config, templates))


def test_the_jinja_global_with_no_request_is_an_error(config, sidecar):
    templates = Jinja2Templates(directory=TEMPLATES)
    veneer_fastapi.install(templates)
    with pytest.raises(ValueError, match="needs the request"):
        templates.get_template("post.html").render(title="x", props=PROPS)
    assert sidecar.requests == []


def test_install_takes_a_jinja_environment(config, sidecar):
    sidecar.answer_json(200, {"status": 200, "html": HTML})
    env = jinja2.Environment(autoescape=True)
    veneer_fastapi.install(env)
    app = FastAPI()
    app.state.veneer = config
    template = env.from_string('{{ veneer_island("PostCard", props) }}')

    @app.get("/")
    def page(request: Request) -> HTMLResponse:
        return HTMLResponse(template.render(request=request, props=PROPS))

    assert get(app).text == HTML


@pytest.mark.anyio
async def test_the_jinja_global_awaits_the_async_client_in_an_async_environment(config, sidecar):
    sidecar.answer_json(200, {"status": 200, "html": HTML})
    env = jinja2.Environment(
        loader=jinja2.FileSystemLoader(TEMPLATES), autoescape=True, enable_async=True
    )
    veneer_fastapi.install(env)
    app = FastAPI()
    app.state.veneer = config
    scope = {"type": "http", "path": "/", "query_string": b"", "headers": [], "app": app}
    html = await env.get_template("post.html").render_async(
        request=Request(scope), title="x", props=PROPS
    )
    assert html == f"<h1>x</h1>\n<main>{HTML}</main>"
