"""The end-to-end tests: the real render sidecar of `@veneer-ts/ssr`, with the blog app of its
tests (`packages/ssr/tests/fixtures/blog-app.mjs`).

They need Node 24 on the PATH and the built package (`pnpm build` in the root of the monorepo).
The default run does not select them (`addopts` in pyproject.toml). Run them with:

    python -m pytest -m e2e
"""

from __future__ import annotations

import logging
import os
import queue
import re
import subprocess
import threading
from collections.abc import Iterator
from pathlib import Path
from typing import Any
from wsgiref.util import setup_testing_defaults

import httpx
import pytest

import veneer.asgi
import veneer.wsgi
from veneer import (
    Config,
    Page,
    RenderError,
    document,
    island_markup,
    render_page,
    render_page_async,
    state_script,
)

pytestmark = pytest.mark.e2e

SSR = Path(__file__).resolve().parents[3] / "packages" / "ssr"
LISTENING = re.compile(r"listening on (http://127\.0\.0\.1:\d+)")
PROPS = {"post": {"title": "From Python", "tags": ["a", "b"]}}
BODY = (
    '<main><article><h1>From Python</h1><ul class="tags"><li>a</li><li>b</li></ul></article></main>'
)
#: The server HTML of the PostCard island of the blog app for PROPS.
CARD = (
    '<article class="post-card"><h2>From Python</h2><ul class="tags"><li>a</li><li>b</li></ul>'
    "</article>"
)
#: The markup of the PostCard island for PROPS.
ISLAND = (
    '<div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>'
    '{"post":{"title":"From Python","tags":["a","b"]}}</script>'
    f"<div data-veneer-root>{CARD}</div></div>"
)


#: The token of the sidecar of `token_sidecar_url`.
TOKEN = "e2e-python-token-0123456789abcdef0123"


def _sidecar(token: str | None) -> Iterator[str]:
    """Starts the sidecar on a free port, gives its URL, and stops it at the end. With a token,
    the sidecar needs it (`VENEER_SIDECAR_TOKEN`). With no token, the sidecar gets no
    `VENEER_SIDECAR_TOKEN`, also when the env of the tests has one.
    """
    command = [
        "node",
        str(SSR / "dist" / "cli.js"),
        str(SSR / "tests" / "fixtures" / "blog-app.mjs"),
        "--port",
        "0",
    ]
    env = {name: value for name, value in os.environ.items() if name != "VENEER_SIDECAR_TOKEN"}
    if token is not None:
        env["VENEER_SIDECAR_TOKEN"] = token
    process = subprocess.Popen(
        command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env=env
    )
    lines: queue.Queue[str | None] = queue.Queue()

    def read() -> None:
        assert process.stdout is not None
        for line in process.stdout:
            lines.put(line)
        lines.put(None)

    reader = threading.Thread(target=read, daemon=True)
    reader.start()
    output: list[str] = []
    try:
        while True:
            line = lines.get(timeout=60)
            if line is None:
                pytest.fail("the sidecar stopped before it listened:\n" + "".join(output))
            output.append(line)
            match = LISTENING.search(line)
            if match:
                break
        yield match.group(1)
    finally:
        process.terminate()
        process.wait(10)
        reader.join(5)
        assert process.stdout is not None
        process.stdout.close()


@pytest.fixture(scope="module")
def sidecar_url():
    """The sidecar with no token, for the tests of this module."""
    yield from _sidecar(None)


@pytest.fixture(scope="module")
def token_sidecar_url():
    """The sidecar that needs TOKEN, for the tests of this module."""
    yield from _sidecar(TOKEN)


@pytest.fixture
def config(sidecar_url):
    return Config(sidecar_url=sidecar_url, timeout=10)


def test_the_sidecar_is_healthy(config):
    assert config.client().healthy() is True


def test_the_client_renders_a_post_from_the_props(config):
    result = config.client().render("/posts/3", {"accept-language": "en"}, PROPS)
    assert result.status == 200
    assert result.body == BODY
    assert result.headers == {}
    assert result.state == {"url": "/posts/3", "props": PROPS}


@pytest.mark.anyio
async def test_the_async_client_renders_a_post_from_the_props(config):
    result = await config.async_client().render("/posts/3", {"accept-language": "en"}, PROPS)
    assert (result.status, result.body) == (200, BODY)
    assert await config.async_client().healthy() is True


def test_the_sidecar_refuses_a_url_that_is_not_a_path(config):
    with pytest.raises(RenderError, match="url must be a path on this site") as raised:
        config.client().render("//evil.example/x", {}, {})
    assert raised.value.status == 400


def test_a_url_with_no_route_gives_404(config):
    assert render_page(config.client(), "/nothing").status == 404


def test_a_render_that_fails_gives_the_fallback(config, caplog):
    with caplog.at_level(logging.WARNING, logger="veneer"):
        page = render_page(config.client(), "/broken", PROPS)
    assert page == Page(200, "", "", {"url": "/broken", "props": PROPS})
    assert "The page renders in the browser" in caplog.records[0].getMessage()


@pytest.mark.anyio
async def test_a_render_that_fails_gives_the_fallback_with_the_async_client(config):
    page = await render_page_async(config.async_client(), "/broken", PROPS)
    assert page == Page(200, "", "", {"url": "/broken", "props": PROPS})


def test_the_clients_render_the_post_card_island(config):
    assert config.client().island("PostCard", PROPS, {"accept-language": "en"}) == ISLAND
    assert config.client().island("PostCard", PROPS) == island_markup("PostCard", PROPS, CARD)


@pytest.mark.anyio
async def test_the_async_client_renders_the_post_card_island(config):
    assert await config.async_client().island("PostCard", PROPS) == ISLAND


def test_an_unknown_island_is_a_render_error(config):
    with pytest.raises(RenderError, match="no island Nope") as raised:
        config.client().island("Nope")
    assert raised.value.status == 404


def test_wsgi_renders_the_page_of_a_post(config):
    environ: dict[str, Any] = {}
    setup_testing_defaults(environ)
    environ.update(PATH_INFO="/posts/3", QUERY_STRING="")
    started: list[str] = []
    body = veneer.wsgi.render(
        environ, lambda status, headers: started.append(status), PROPS, config=config
    )
    html = b"".join(body).decode("utf-8")
    assert started == ["200 OK"]
    assert html == document(Page(200, "", BODY, {"url": "/posts/3", "props": PROPS}))
    assert state_script({"url": "/posts/3", "props": PROPS}) in html


def test_wsgi_renders_the_post_card_island(config):
    environ: dict[str, Any] = {}
    setup_testing_defaults(environ)
    assert veneer.wsgi.island(environ, "PostCard", PROPS, config=config) == ISLAND


@pytest.mark.anyio
async def test_asgi_renders_the_page_of_a_post_and_the_island(config):
    async def app(scope: dict[str, Any], receive: Any, send: Any) -> None:
        if scope["path"] == "/island":
            card = await veneer.asgi.island(scope, "PostCard", PROPS, config=config)
            await send({"type": "http.response.start", "status": 200, "headers": []})
            await send({"type": "http.response.body", "body": card.encode()})
        else:
            await veneer.asgi.render(scope, send, PROPS, config=config)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        page = await client.get("/posts/3")
        missing = await client.get("/nothing")
        island = await client.get("/island")
    assert page.status_code == 200
    assert f"<body>{BODY}<script" in page.text
    assert missing.status_code == 404
    assert island.text == ISLAND


NO_TOKEN = (
    "the sidecar answered 401: the client has no token. Give the client the token of the sidecar."
)
BAD_TOKEN = (
    "the sidecar answered 401: the token of the client is incorrect. "
    "Give the client the token of the sidecar."
)


def test_the_client_with_the_token_renders_with_a_sidecar_that_needs_it(token_sidecar_url):
    config = Config(sidecar_url=token_sidecar_url, timeout=10, token=TOKEN)
    assert config.client().render("/posts/3", {}, PROPS).body == BODY
    assert config.client().island("PostCard", PROPS) == ISLAND


@pytest.mark.anyio
async def test_the_async_client_with_the_token_renders_with_a_sidecar_that_needs_it(
    token_sidecar_url,
):
    config = Config(sidecar_url=token_sidecar_url, timeout=10, token=TOKEN)
    assert (await config.async_client().render("/posts/3", {}, PROPS)).body == BODY
    assert await config.async_client().island("PostCard", PROPS) == ISLAND


@pytest.mark.parametrize(
    ("token", "message"),
    [(None, NO_TOKEN), ("a-wrong-python-token-0123456789abcdef", BAD_TOKEN)],
    ids=["no token", "bad token"],
)
@pytest.mark.anyio
async def test_the_clients_with_no_token_or_a_bad_token_get_a_render_error_401(
    token_sidecar_url, token, message
):
    config = Config(sidecar_url=token_sidecar_url, timeout=10, token=token)
    calls = [
        lambda: config.client().render("/posts/3", {}, PROPS),
        lambda: config.client().island("PostCard", PROPS),
    ]
    for call in calls:
        with pytest.raises(RenderError) as raised:
            call()
        assert (str(raised.value), raised.value.status) == (message, 401)
    for async_call in [
        config.async_client().render("/posts/3", {}, PROPS),
        config.async_client().island("PostCard", PROPS),
    ]:
        with pytest.raises(RenderError) as raised:
            await async_call
        assert (str(raised.value), raised.value.status) == (message, 401)


def test_wsgi_with_the_token_renders_and_with_no_token_raises_the_render_error(token_sidecar_url):
    environ: dict[str, Any] = {}
    setup_testing_defaults(environ)
    environ.update(PATH_INFO="/posts/3", QUERY_STRING="")
    config = Config(sidecar_url=token_sidecar_url, timeout=10, token=TOKEN)
    body = veneer.wsgi.render(environ, lambda status, headers: None, PROPS, config=config)
    assert f"<body>{BODY}<script" in b"".join(body).decode("utf-8")
    no_token = Config(sidecar_url=token_sidecar_url, timeout=10, token=None)
    with pytest.raises(RenderError, match="the client has no token"):
        veneer.wsgi.render(environ, lambda status, headers: None, PROPS, config=no_token)
