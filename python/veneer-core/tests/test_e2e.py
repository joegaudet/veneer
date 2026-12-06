"""The end-to-end tests: the real render sidecar of `@veneer-ts/ssr`, with the blog app of its
tests (`packages/ssr/tests/fixtures/blog-app.mjs`).

They need Node 24 on the PATH and the built package (`pnpm build` in the root of the monorepo).
The default run does not select them (`addopts` in pyproject.toml). Run them with:

    python -m pytest -m e2e
"""

from __future__ import annotations

import logging
import queue
import re
import subprocess
import threading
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


@pytest.fixture(scope="module")
def sidecar_url():
    """Starts the sidecar on a free port, and stops it after the tests of this module."""
    command = [
        "node",
        str(SSR / "dist" / "cli.js"),
        str(SSR / "tests" / "fixtures" / "blog-app.mjs"),
        "--port",
        "0",
    ]
    process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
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
