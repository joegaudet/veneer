"""`veneer.asgi`: a plain ASGI app, called with `httpx.ASGITransport`."""

from __future__ import annotations

import logging
from typing import Any

import httpx
import pytest

import veneer.asgi
from veneer import Config, Page, RenderError, Unavailable, document, island_markup

pytestmark = pytest.mark.anyio

PROPS = {"post": {"title": "Hello", "tags": ["a", "b"]}}
ISLAND_HTML = (
    '<div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>'
    '{"post":{"title":"Hello","tags":["a","b"]}}</script>'
    "<div data-veneer-root><article>Hello</article></div></div>"
)


def page_app(config: Config, props: Any = PROPS, **options: Any) -> Any:
    async def app(scope: dict[str, Any], receive: Any, send: Any) -> None:
        assert scope["type"] == "http"
        await veneer.asgi.render(scope, send, props, config=config, **options)

    return app


def island_app(config: Config, name: str = "PostCard") -> Any:
    async def app(scope: dict[str, Any], receive: Any, send: Any) -> None:
        markup = await veneer.asgi.island(scope, name, PROPS, config=config)
        body = f"<main>{markup}</main>".encode()
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": body})

    return app


async def get(app: Any, url: str, **headers: str) -> httpx.Response:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        return await client.get(url, headers=headers)


@pytest.fixture
def config(sidecar):
    return Config(sidecar_url=sidecar.url, timeout=1)


@pytest.fixture
def down(refused_url):
    return Config(sidecar_url=refused_url)


async def test_render_answers_the_document(config, sidecar):
    result = sidecar.answer_result(headers={"cache-control": "no-store"})
    response = await get(page_app(config), "/posts/1")
    assert response.status_code == 200
    assert response.headers["content-type"] == "text/html; charset=utf-8"
    assert response.headers["content-length"] == str(len(response.content))
    assert response.headers["cache-control"] == "no-store"
    assert response.text == document(Page(200, result["head"], result["body"], result["state"]))


async def test_render_sends_the_full_path_the_props_and_the_forward_headers(config, sidecar):
    sidecar.answer_result()
    await get(
        page_app(config),
        "/caf%C3%A9/1?tab=a%20b",
        **{"accept-language": "fr-CA", "cookie": "sessionid=secret"},
    )
    assert sidecar.requests[0].json() == {
        "url": "/caf%C3%A9/1?tab=a%20b",
        "headers": {"accept-language": "fr-CA"},
        "props": PROPS,
    }


def test_request_url_escapes_the_path_and_keeps_the_query():
    scope = {"type": "http", "path": "/café x/%", "query_string": b"q=a%20b", "headers": []}
    assert veneer.asgi.request_url(scope) == "/caf%C3%A9%20x/%25?q=a%20b"
    assert veneer.asgi.request_url({**scope, "query_string": b""}) == "/caf%C3%A9%20x/%25"


def test_request_headers_gives_the_first_value_of_each_name():
    scope = {
        "type": "http",
        "headers": [(b"accept-language", b"fr"), (b"accept-language", b"en"), (b"x-a", b"1")],
    }
    assert veneer.asgi.request_headers(scope) == {"accept-language": "fr", "x-a": "1"}


async def test_a_path_that_is_not_a_path_on_this_site_answers_404(config, sidecar):
    sent: list[dict[str, Any]] = []

    async def send(message: dict[str, Any]) -> None:
        sent.append(message)

    scope = {"type": "http", "path": "//evil.example/x", "query_string": b"", "headers": []}
    await veneer.asgi.render(scope, send, PROPS, config=config)
    assert sent[0]["status"] == 404
    assert sidecar.requests == []


async def test_a_404_of_the_app_answers_404(config, sidecar):
    sidecar.answer_result(status=404, head="", body="<main>Not found</main>")
    response = await get(page_app(config), "/nothing")
    assert response.status_code == 404
    assert "<main>Not found</main>" in response.text


async def test_the_status_argument_replaces_the_status_of_the_sidecar(config, sidecar):
    sidecar.answer_result()
    assert (await get(page_app(config, status=410), "/")).status_code == 410


async def test_the_headers_of_the_result_do_not_replace_the_headers_of_the_body(config, sidecar):
    sidecar.answer_result(headers={"content-type": "text/plain", "content-length": "1"})
    response = await get(page_app(config), "/")
    assert response.headers.get_list("content-type") == ["text/html; charset=utf-8"]
    assert response.headers.get_list("content-length") == [str(len(response.content))]


async def test_a_redirect_answers_302_with_the_location(config, sidecar):
    sidecar.answer_result(status=302, head="", body="", headers={"location": "/posts/2"})
    response = await get(page_app(config), "/posts/old")
    assert response.status_code == 302
    assert response.headers["location"] == "/posts/2"


async def test_a_render_error_raises(config, sidecar):
    sidecar.answer_json(400, {"error": "props must be an object"})
    with pytest.raises(RenderError, match="props must be an object"):
        await get(page_app(config), "/")


async def test_fallback_answers_the_document_with_an_empty_root(down, caplog):
    with caplog.at_level(logging.WARNING, logger="veneer"):
        response = await get(page_app(down), "/posts/1?tab=a")
    assert response.status_code == 200
    state = {"url": "/posts/1?tab=a", "props": PROPS}
    assert response.text == document(Page(200, "", "", state))
    [record] = caplog.records
    assert "The page renders in the browser" in record.getMessage()


async def test_a_401_raises_the_render_error_and_does_not_fall_back(sidecar):
    sidecar.answer_json(401, {"error": "unauthorized"})
    config = Config(sidecar_url=sidecar.url, timeout=1, token="asgi-token-0123456789abcdef0123456")
    with pytest.raises(RenderError, match="the token of the client is incorrect") as raised:
        await get(page_app(config), "/")
    assert raised.value.status == 401


async def test_the_warning_of_the_fallback_does_not_have_the_token(refused_url, caplog):
    token = "asgi-token-0123456789abcdef0123456"
    with caplog.at_level(logging.WARNING, logger="veneer"):
        await get(page_app(Config(sidecar_url=refused_url, token=token)), "/posts/1")
        await get(island_app(Config(sidecar_url=refused_url, token=token)), "/")
    assert len(caplog.records) == 2
    assert token not in caplog.text


async def test_without_fallback_unavailable_goes_up(refused_url):
    with pytest.raises(Unavailable):
        await get(page_app(Config(sidecar_url=refused_url, fallback=False)), "/")


async def test_island_gives_the_markup_of_the_sidecar(config, sidecar):
    sidecar.answer_json(200, {"status": 200, "html": ISLAND_HTML})
    response = await get(island_app(config), "/", **{"accept-language": "fr", "cookie": "a=b"})
    assert response.text == f"<main>{ISLAND_HTML}</main>"
    assert sidecar.requests[0].json() == {
        "name": "PostCard",
        "props": PROPS,
        "headers": {"accept-language": "fr"},
    }


async def test_island_fallback_gives_the_markup_with_an_empty_body(down, caplog):
    with caplog.at_level(logging.WARNING, logger="veneer"):
        response = await get(island_app(down), "/")
    assert response.text == f"<main>{island_markup('PostCard', PROPS, '')}</main>"
    [record] = caplog.records
    assert "The island PostCard renders in the browser" in record.getMessage()


async def test_island_an_unknown_island_raises(config, sidecar):
    sidecar.answer_json(404, {"error": "no island Nope"})
    with pytest.raises(RenderError, match="no island Nope"):
        await get(island_app(config, "Nope"), "/")
