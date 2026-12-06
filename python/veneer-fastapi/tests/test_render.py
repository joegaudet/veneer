"""`await veneer_fastapi.render(request, props)`, with the TestClient of FastAPI and the fake
sidecar of conftest.py.
"""

from __future__ import annotations

import datetime
import logging
import uuid
from typing import Any

import pytest
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient
from pydantic import BaseModel
from starlette.responses import HTMLResponse, RedirectResponse
from veneer import Page, document

import veneer_fastapi
from veneer_fastapi import Config, RenderError, Unavailable, UnsafeRedirect

PROPS = {"post": {"id": 1, "title": "Post 1"}}


def make_app(app_config: Config | None = None, props: Any = PROPS, **options: Any) -> FastAPI:
    """An app with one route for each path. The route renders the page with Veneer. `options`
    are the keyword arguments of `render()`.
    """
    app = FastAPI()
    if app_config is not None:
        app.state.veneer = app_config

    @app.get("/{path:path}")
    async def page(request: Request) -> Any:
        return await veneer_fastapi.render(request, props, **options)

    return app


def get(app: FastAPI, url: str, **headers: str) -> Any:
    with TestClient(app) as client:
        return client.get(url, headers=headers, follow_redirects=False)


@pytest.fixture
def config(sidecar):
    return Config(sidecar_url=sidecar.url, timeout=1)


@pytest.fixture
def down(refused_url):
    return Config(sidecar_url=refused_url)


def test_success_answers_the_document(config, sidecar):
    result = sidecar.answer_result(headers={"cache-control": "no-store"})
    response = get(make_app(config), "/posts/1")
    assert response.status_code == 200
    assert response.headers["content-type"] == "text/html; charset=utf-8"
    assert response.headers["cache-control"] == "no-store"
    page = Page(200, result["head"], result["body"], result["state"])
    assert response.text == document(page)


def test_the_request_has_the_full_path_the_props_and_the_forward_headers(config, sidecar):
    sidecar.answer_result()
    get(
        make_app(config),
        "/posts/1?tab=comments",
        **{
            "accept-language": "fr-CA",
            "cookie": "sessionid=secret",
            "authorization": "Bearer secret",
            "x-request-id": "abc",
        },
    )
    assert sidecar.requests[0].json() == {
        "url": "/posts/1?tab=comments",
        "headers": {"accept-language": "fr-CA"},
        "props": PROPS,
    }


def test_the_forward_headers_of_the_config(sidecar):
    sidecar.answer_result()
    config = Config(sidecar_url=sidecar.url, forward_headers=["X-Request-Id"])
    get(make_app(config), "/", **{"accept-language": "fr", "x-request-id": "abc"})
    assert sidecar.requests[0].json()["headers"] == {"x-request-id": "abc"}


def test_the_path_is_escaped(config, sidecar):
    sidecar.answer_result()
    get(make_app(config), "/caf%C3%A9/a%20b?q=a%20b")
    assert sidecar.requests[0].json()["url"] == "/caf%C3%A9/a%20b?q=a%20b"


class Post(BaseModel):
    id: uuid.UUID
    title: str
    at: datetime.datetime


class PostPage(BaseModel):
    post: Post


def test_props_go_through_the_jsonable_encoder_of_fastapi(config, sidecar):
    sidecar.answer_result()
    post = Post(
        id=uuid.UUID("12345678-1234-5678-1234-567812345678"),
        title="Post 1",
        at=datetime.datetime(2026, 12, 5, 9, 30, tzinfo=datetime.timezone.utc),
    )
    get(make_app(config, PostPage(post=post)), "/posts/1")
    get(make_app(config, {"post": post}), "/posts/1")
    expected = {
        "post": {
            "id": "12345678-1234-5678-1234-567812345678",
            "title": "Post 1",
            "at": "2026-12-05T09:30:00Z",
        }
    }
    assert [received.json()["props"] for received in sidecar.requests] == [expected, expected]


def test_no_props_sends_an_empty_object(config, sidecar):
    sidecar.answer_result()
    get(make_app(config, None), "/")
    assert sidecar.requests[0].json()["props"] == {}


@pytest.mark.parametrize("props", [["post"], "post", 1])
def test_props_that_are_not_an_object_are_an_error(config, sidecar, props):
    with pytest.raises(TypeError, match="props must be"):
        get(make_app(config, props), "/")
    assert sidecar.requests == []


def test_the_headers_of_the_result_do_not_replace_the_headers_of_the_body(config, sidecar):
    sidecar.answer_result(headers={"content-type": "text/plain", "content-length": "1"})
    response = get(make_app(config), "/")
    assert response.headers.get_list("content-type") == ["text/html; charset=utf-8"]
    assert response.headers.get_list("content-length") == [str(len(response.content))]


def test_a_redirect_of_the_sidecar_gives_a_redirect(config, sidecar):
    sidecar.answer_result(
        status=302, head="", body="", headers={"location": "/posts/2", "cache-control": "no-store"}
    )
    response = get(make_app(config), "/posts/old")
    assert response.status_code == 302
    assert response.headers["location"] == "/posts/2"
    assert response.headers["cache-control"] == "no-store"


def test_a_redirect_to_a_location_that_is_not_a_path_is_refused(config, sidecar):
    sidecar.answer_result(status=302, head="", body="", headers={"location": "//evil.example/"})
    with pytest.raises(UnsafeRedirect):
        get(make_app(config), "/posts/old")


def test_a_404_status_of_the_sidecar_gives_a_404_page(config, sidecar):
    result = sidecar.answer_result(status=404, head="", body="<main><h1>Not found</h1></main>")
    response = get(make_app(config), "/nothing")
    assert response.status_code == 404
    assert result["body"] in response.text


def test_the_status_argument_replaces_the_status_of_the_sidecar(config, sidecar):
    sidecar.answer_result(status=200)
    assert get(make_app(config, status=404), "/posts/9").status_code == 404


def test_the_document_options_of_the_config(sidecar):
    result = sidecar.answer_result()
    config = Config(
        sidecar_url=sidecar.url,
        assets={"styles": ["/app.css"], "scripts": ["/app.js"]},
        lang="en",
        root_id="veneer-root",
    )
    html = get(make_app(config), "/").text
    page = Page(200, result["head"], result["body"], result["state"])
    assert html == document(page, assets=config.assets, lang="en", root_id="veneer-root")
    assert '    <script type="module" src="/app.js"></script>\n' in html
    assert '<div id="veneer-root"><main><h1>Post 1</h1></main></div>' in html


def test_the_render_answers_are_responses_of_starlette(config, sidecar):
    sidecar.answer_result()
    seen: list[Any] = []
    app = FastAPI()
    app.state.veneer = config

    @app.get("/")
    async def page(request: Request) -> Any:
        seen.append(await veneer_fastapi.render(request))
        sidecar.answer_result(status=302, head="", body="", headers={"location": "/a"})
        seen.append(await veneer_fastapi.render(request))
        return seen[0]

    get(app, "/")
    assert isinstance(seen[0], HTMLResponse)
    assert isinstance(seen[1], RedirectResponse)


@pytest.mark.anyio
async def test_a_url_that_is_not_a_path_on_this_site_is_not_found(config, sidecar):
    app = FastAPI()
    app.state.veneer = config
    scope = {"type": "http", "path": "//evil.example/x", "query_string": b"", "headers": []}
    with pytest.raises(HTTPException) as raised:
        await veneer_fastapi.render(Request({**scope, "app": app}), PROPS)
    assert raised.value.status_code == 404
    assert sidecar.requests == []


TOKEN = "fastapi-test-token-0123456789abcdef0123"


def test_the_token_of_the_config_goes_to_the_sidecar(sidecar):
    sidecar.answer_result()
    get(make_app(Config(sidecar_url=sidecar.url, timeout=1, token=TOKEN)), "/posts/1")
    assert sidecar.requests[0].headers["authorization"] == f"Bearer {TOKEN}"


def test_a_401_is_a_render_error_and_not_a_fallback(sidecar):
    sidecar.answer_json(401, {"error": "unauthorized"})
    app = make_app(Config(sidecar_url=sidecar.url, timeout=1, token=TOKEN))
    with pytest.raises(RenderError, match="the token of the client is incorrect") as raised:
        get(app, "/posts/1")
    assert raised.value.status == 401
    assert TOKEN not in str(raised.value)


def test_the_warning_of_the_fallback_does_not_have_the_token(refused_url, caplog):
    with caplog.at_level(logging.WARNING, logger="veneer_fastapi"):
        get(make_app(Config(sidecar_url=refused_url, token=TOKEN)), "/posts/1")
    assert len(caplog.records) == 1
    assert TOKEN not in caplog.text


def test_a_render_error_is_not_a_fallback(config, sidecar):
    sidecar.answer_json(400, {"error": "props must be an object"})
    with pytest.raises(RenderError, match="props must be an object"):
        get(make_app(config), "/")


def test_fallback_renders_an_empty_root_and_the_state(down, caplog):
    with caplog.at_level(logging.WARNING, logger="veneer_fastapi"):
        response = get(make_app(down), "/posts/1?tab=comments")
    assert response.status_code == 200
    state = {"url": "/posts/1?tab=comments", "props": PROPS}
    assert response.text == document(Page(200, "", "", state))
    [record] = caplog.records
    assert record.levelno == logging.WARNING
    assert record.name == "veneer_fastapi"
    assert "The page renders in the browser" in record.getMessage()


def test_fallback_keeps_the_status_argument(down):
    assert get(make_app(down, status=404), "/posts/9").status_code == 404


def test_fallback_on_a_500_of_the_sidecar(config, sidecar):
    sidecar.answer_json(500, {"error": "the render failed"})
    response = get(make_app(config, {"a": 1}), "/")
    assert response.status_code == 200
    assert response.text == document(Page(200, "", "", {"url": "/", "props": {"a": 1}}))


def test_fallback_on_a_timeout(sidecar):
    sidecar.hold = True
    sidecar.answer_result()
    response = get(make_app(Config(sidecar_url=sidecar.url, timeout=0.2)), "/")
    assert response.status_code == 200
    assert response.text == document(Page(200, "", "", {"url": "/", "props": PROPS}))


def test_without_fallback_unavailable_goes_up(refused_url):
    with pytest.raises(Unavailable):
        get(make_app(Config(sidecar_url=refused_url, fallback=False)), "/")


def test_the_config_argument_replaces_the_config_of_the_app(config, sidecar, refused_url):
    sidecar.answer_result()
    app = make_app(Config(sidecar_url=refused_url, fallback=False), config=config)
    assert get(app, "/").status_code == 200
    assert len(sidecar.requests) == 1


def test_with_no_config_the_default_config_reads_veneer_url(sidecar, monkeypatch):
    monkeypatch.setenv("VENEER_URL", sidecar.url)
    sidecar.answer_result()
    assert get(make_app(None), "/").status_code == 200
    assert len(sidecar.requests) == 1


def test_a_config_of_the_app_that_is_not_a_config_is_an_error(sidecar):
    app = make_app(None)
    app.state.veneer = {"sidecar_url": sidecar.url}
    with pytest.raises(TypeError, match="app.state.veneer"):
        get(app, "/")
