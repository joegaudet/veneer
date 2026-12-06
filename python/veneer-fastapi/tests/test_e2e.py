"""The end-to-end tests: the real render sidecar of `@veneer-ts/ssr`, with the blog app of its
tests (`packages/ssr/tests/fixtures/blog-app.mjs`), and a FastAPI app with the TestClient.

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

import pytest
from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse
from fastapi.templating import Jinja2Templates
from fastapi.testclient import TestClient
from veneer import Page, document, island_markup, state_script

import veneer_fastapi
from veneer_fastapi import Config, RenderError

pytestmark = pytest.mark.e2e

SSR = Path(__file__).resolve().parents[3] / "packages" / "ssr"
TEMPLATES = Path(__file__).resolve().parent / "templates"
LISTENING = re.compile(r"listening on (http://127\.0\.0\.1:\d+)")
PROPS = {"post": {"title": "From FastAPI", "tags": ["a", "b"]}}
BODY = (
    '<main><article><h1>From FastAPI</h1><ul class="tags"><li>a</li><li>b</li></ul></article>'
    "</main>"
)
#: The server HTML of the PostCard island of the blog app for PROPS.
CARD = (
    '<article class="post-card"><h2>From FastAPI</h2><ul class="tags"><li>a</li><li>b</li></ul>'
    "</article>"
)
#: The markup of the PostCard island for PROPS.
ISLAND = (
    '<div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>'
    '{"post":{"title":"From FastAPI","tags":["a","b"]}}</script>'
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


def _test_client(config: Config) -> Iterator[TestClient]:
    """The TestClient of an app with the config, a page route, an island route and a template
    route.
    """
    app = FastAPI()
    app.state.veneer = config
    templates = Jinja2Templates(directory=TEMPLATES)
    veneer_fastapi.install(templates)

    @app.get("/island/{name}")
    async def island(request: Request, name: str) -> HTMLResponse:
        return HTMLResponse(await veneer_fastapi.island(request, name, PROPS))

    @app.get("/template")
    async def template(request: Request) -> Any:
        context = {"title": "Post", "props": PROPS}
        return templates.TemplateResponse(request, "post.html", context)

    @app.get("/{path:path}")
    async def page(request: Request) -> HTMLResponse:
        return await veneer_fastapi.render(request, PROPS)

    with TestClient(app) as client:
        yield client


@pytest.fixture
def client(sidecar_url):
    yield from _test_client(Config(sidecar_url=sidecar_url, timeout=10))


def test_render_gives_the_page_of_a_post(client):
    response = client.get("/posts/3", headers={"accept-language": "en"})
    assert response.status_code == 200
    assert response.text == document(Page(200, "", BODY, {"url": "/posts/3", "props": PROPS}))
    assert state_script({"url": "/posts/3", "props": PROPS}) in response.text


def test_a_url_with_no_route_gives_404(client):
    assert client.get("/nothing").status_code == 404


def test_a_render_that_fails_gives_the_fallback(client, caplog):
    with caplog.at_level(logging.WARNING, logger="veneer_fastapi"):
        response = client.get("/broken")
    assert response.status_code == 200
    assert response.text == document(Page(200, "", "", {"url": "/broken", "props": PROPS}))
    assert "The page renders in the browser" in caplog.records[0].getMessage()


def test_island_gives_the_markup_of_the_post_card(client):
    response = client.get("/island/PostCard")
    assert response.text == ISLAND
    assert response.text == island_markup("PostCard", PROPS, CARD)


def test_the_jinja_global_writes_the_post_card(client):
    assert client.get("/template").text == f"<h1>Post</h1>\n<main>{ISLAND}</main>"


def test_an_unknown_island_is_a_render_error(client):
    with pytest.raises(RenderError, match="no island Nope") as raised:
        client.get("/island/Nope")
    assert raised.value.status == 404


def test_the_token_of_the_config_renders_with_a_sidecar_that_needs_it(token_sidecar_url):
    for client in _test_client(Config(sidecar_url=token_sidecar_url, timeout=10, token=TOKEN)):
        page = client.get("/posts/3")
        assert page.status_code == 200
        assert page.text == document(Page(200, "", BODY, {"url": "/posts/3", "props": PROPS}))
        assert client.get("/island/PostCard").text == ISLAND


@pytest.mark.parametrize(
    ("token", "cause"),
    [
        (None, "the client has no token"),
        ("a-wrong-fastapi-token-0123456789abcdef", "the token of the client is incorrect"),
    ],
    ids=["no token", "bad token"],
)
def test_no_token_or_a_bad_token_is_a_render_error_401(token_sidecar_url, token, cause):
    message = f"the sidecar answered 401: {cause}. Give the client the token of the sidecar."
    for client in _test_client(Config(sidecar_url=token_sidecar_url, timeout=10, token=token)):
        for path in ["/posts/3", "/island/PostCard"]:
            with pytest.raises(RenderError) as raised:
                client.get(path)
            assert (str(raised.value), raised.value.status) == (message, 401)
