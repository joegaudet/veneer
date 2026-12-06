"""`render()` with a page template of the app, and the Markup helpers for a Jinja template.

The page template gets `veneer_head`, `veneer_body` and `veneer_state`, as the page template of
veneer-django gets them. The templates are in a `DictLoader`, so Prettier does not change their
bytes.
"""

from __future__ import annotations

import logging
from typing import Any

import jinja2
import pytest
import veneer
from fastapi import FastAPI, Request
from fastapi.templating import Jinja2Templates
from fastapi.testclient import TestClient
from markupsafe import Markup
from pydantic import BaseModel
from veneer import Page

import veneer_fastapi
from veneer_fastapi import Config, RenderError, Unavailable

PROPS = {"post": {"id": 1, "title": "Post 1"}}

# A page template with the bytes of `veneer.document(page, root_id="veneer-root")` for a page
# with head HTML. The page template of the README adds the assets to it.
PAGE = """<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    {{ veneer_head }}
  </head>
  <body><div id="veneer-root">{{ veneer_body }}</div>{{ veneer_state }}</body>
</html>
"""

PARTS = "{{ title }}|{{ veneer_head }}|{{ veneer_body }}|{{ veneer_state }}|{{ request.url.path }}"


def make_templates() -> Jinja2Templates:
    loader = jinja2.DictLoader({"page.html": PAGE, "parts.html": PARTS})
    env = jinja2.Environment(loader=loader, autoescape=True, keep_trailing_newline=True)
    return Jinja2Templates(env=env)


def make_app(config: Config, template_name: str = "parts.html", **options: Any) -> FastAPI:
    app = FastAPI()
    app.state.veneer = config
    templates = make_templates()

    @app.get("/{path:path}")
    async def page(request: Request) -> Any:
        return await veneer_fastapi.render(
            request, PROPS, templates=templates, template_name=template_name, **options
        )

    return app


def get(app: FastAPI, url: str = "/posts/1", **headers: str) -> Any:
    with TestClient(app) as client:
        return client.get(url, headers=headers, follow_redirects=False)


@pytest.fixture
def config(sidecar):
    return Config(sidecar_url=sidecar.url, timeout=1)


@pytest.fixture
def down(refused_url):
    return Config(sidecar_url=refused_url)


def test_the_template_gets_the_head_the_body_and_the_state(config, sidecar):
    result = sidecar.answer_result(headers={"cache-control": "no-store"})
    response = get(make_app(config, context={"title": "<Blog>"}))
    assert response.status_code == 200
    assert response.headers["content-type"] == "text/html; charset=utf-8"
    assert response.headers["cache-control"] == "no-store"
    state = veneer.state_script(result["state"])
    assert response.text == f"&lt;Blog&gt;|{result['head']}|{result['body']}|{state}|/posts/1"


def test_a_page_template_can_give_the_bytes_of_the_document(config, sidecar):
    result = sidecar.answer_result()
    response = get(make_app(config, "page.html"))
    page = Page(200, result["head"], result["body"], result["state"])
    assert response.text == veneer.document(page, root_id="veneer-root")


def test_the_three_values_replace_the_same_names_in_the_context(config, sidecar):
    result = sidecar.answer_result()
    context = {"title": "t", "veneer_head": "x", "veneer_body": "x", "veneer_state": "x"}
    response = get(make_app(config, context=context))
    assert response.text.startswith(f"t|{result['head']}|{result['body']}|<script")


def test_the_template_keeps_the_status_and_the_status_argument(config, sidecar):
    sidecar.answer_result(status=404)
    assert get(make_app(config)).status_code == 404
    assert get(make_app(config, status=410)).status_code == 410


def test_a_redirect_of_the_sidecar_gives_a_redirect_and_no_template(config, sidecar):
    sidecar.answer_result(status=302, head="", body="", headers={"location": "/login"})
    response = get(make_app(config))
    assert response.status_code == 302
    assert response.headers["location"] == "/login"


def test_the_fallback_renders_the_template_with_an_empty_head_and_body(down, caplog):
    with caplog.at_level(logging.WARNING, logger="veneer_fastapi"):
        response = get(make_app(down, context={"title": "t"}), "/posts/1?tab=comments")
    assert response.status_code == 200
    state = veneer.state_script({"url": "/posts/1?tab=comments", "props": PROPS})
    assert response.text == f"t|||{state}|/posts/1"
    [record] = caplog.records
    assert record.name == "veneer_fastapi"


def test_a_render_error_is_not_a_fallback(config, sidecar):
    sidecar.answer_json(400, {"error": "props must be an object"})
    with pytest.raises(RenderError, match="props must be an object"):
        get(make_app(config))


def test_without_fallback_unavailable_goes_up(refused_url):
    with pytest.raises(Unavailable):
        get(make_app(Config(sidecar_url=refused_url, fallback=False)))


@pytest.mark.parametrize(
    "options",
    [
        {"template_name": "parts.html"},
        {"templates": "templates"},
        {"context": {"title": "t"}},
    ],
    ids=["template_name with no templates", "templates with no template_name", "context"],
)
def test_the_template_arguments_go_together(config, sidecar, options):
    app = FastAPI()
    app.state.veneer = config
    if "templates" in options:
        options = {"templates": make_templates()}

    @app.get("/")
    async def page(request: Request) -> Any:
        return await veneer_fastapi.render(request, PROPS, **options)

    with pytest.raises(TypeError, match="template_name and templates"):
        get(app, "/")
    assert sidecar.requests == []


class Post(BaseModel):
    id: int
    title: str


def test_state_script_is_markup_with_the_bytes_of_the_core():
    state = {"url": "/posts/1", "props": {"post": Post(id=1, title="</script>")}}
    script = veneer_fastapi.state_script(state)
    assert isinstance(script, Markup)
    plain = {"url": "/posts/1", "props": {"post": {"id": 1, "title": "</script>"}}}
    assert script == veneer.state_script(plain)
    assert "</script>" not in script.removesuffix("</script>")


def test_island_markup_is_markup_with_the_bytes_of_the_core():
    markup = veneer_fastapi.island_markup("PostCard", {"post": Post(id=1, title="A")}, "<p>A</p>")
    assert isinstance(markup, Markup)
    props = {"post": {"id": 1, "title": "A"}}
    assert markup == veneer.island_markup("PostCard", props, "<p>A</p>")


def test_island_markup_checks_the_name_and_the_props():
    with pytest.raises(ValueError, match="the name of an island"):
        veneer_fastapi.island_markup("<bad>", {}, "")
    with pytest.raises(TypeError, match="mapping"):
        veneer_fastapi.island_markup("PostCard", ["a"], "")
