"""The end-to-end tests: the real render sidecar of `@veneer-ts/ssr`, with the blog app of its
tests (`packages/ssr/tests/fixtures/blog-app.mjs`).

They need Node 24 on the PATH and the built package (`pnpm build` in the root of the monorepo).
The default run does not select them (`addopts` in pyproject.toml). Run them with:

    python -m pytest -m e2e
"""

from __future__ import annotations

import queue
import re
import subprocess
import threading
from pathlib import Path

import pytest
from django.template import engines

import veneer_django
from veneer_django import RenderError, client, island_markup, state_script

pytestmark = pytest.mark.e2e

SSR = Path(__file__).resolve().parents[3] / "packages" / "ssr"
LISTENING = re.compile(r"listening on (http://127\.0\.0\.1:\d+)")
PROPS = {"post": {"title": "From Django", "tags": ["a", "b"]}}
BODY = (
    '<main><article><h1>From Django</h1><ul class="tags"><li>a</li><li>b</li></ul></article></main>'
)
#: The server HTML of the PostCard island of the blog app for PROPS.
CARD = (
    '<article class="post-card"><h2>From Django</h2><ul class="tags"><li>a</li><li>b</li></ul>'
    "</article>"
)
#: The markup of the PostCard island for PROPS.
ISLAND = (
    '<div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>'
    '{"post":{"title":"From Django","tags":["a","b"]}}</script>'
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

    threading.Thread(target=read, daemon=True).start()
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


@pytest.fixture
def veneer(settings, sidecar_url):
    settings.VENEER = {"SIDECAR_URL": sidecar_url, "TIMEOUT": 10}
    return settings.VENEER


def test_the_sidecar_is_healthy(veneer):
    assert client.healthy() is True


def test_the_client_renders_a_post_from_the_props(veneer):
    result = client.render("/posts/3", {"accept-language": "en"}, PROPS)
    assert result.status == 200
    assert result.body == BODY
    assert result.headers == {}
    assert result.state == {"url": "/posts/3", "props": PROPS}


def test_render_gives_the_page_of_a_post(veneer, rf):
    response = veneer_django.render(rf.get("/posts/3"), PROPS)
    assert response.status_code == 200
    html = response.content.decode("utf-8")
    assert f'<div id="veneer-root">{BODY}</div>' in html
    assert state_script({"url": "/posts/3", "props": PROPS}) in html


def test_a_url_with_no_route_gives_404(veneer, rf):
    assert veneer_django.render(rf.get("/nothing")).status_code == 404


def test_the_sidecar_refuses_a_url_that_is_not_a_path(veneer):
    with pytest.raises(RenderError, match="url must be a path on this site") as raised:
        client.render("//evil.example/x", {}, {})
    assert raised.value.status == 400


def test_the_client_renders_the_post_card_island(veneer):
    assert client.island("PostCard", PROPS, {"accept-language": "en"}) == ISLAND


def test_the_island_has_the_bytes_of_island_markup(veneer):
    assert client.island("PostCard", PROPS) == island_markup("PostCard", PROPS, CARD)


def test_island_gives_the_markup_of_the_post_card(veneer, rf):
    assert veneer_django.island(rf.get("/posts/3"), "PostCard", PROPS) == ISLAND


def test_the_tag_writes_the_post_card(veneer, rf):
    template = engines["django"].from_string(
        '{% load veneer %}<main>{% veneer_island "PostCard" props %}</main>'
    )
    assert template.render({"props": PROPS}, rf.get("/posts/3")) == f"<main>{ISLAND}</main>"


def test_an_unknown_island_is_a_render_error(veneer, rf):
    with pytest.raises(RenderError, match="no island Nope") as raised:
        veneer_django.island(rf.get("/"), "Nope")
    assert raised.value.status == 404
