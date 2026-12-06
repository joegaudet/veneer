"""The routes of the README load a post with SQLAlchemy 2.0 and send it as props. These tests run
the code blocks of the README, on SQLite (aiosqlite) and with the fake sidecar of conftest.py.

Each test runs the SQLAlchemy block, then one route block, in a new namespace with a new app.
The engine URL of the README is the only change.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import httpx
import jinja2
import pytest
from fastapi import FastAPI, Request
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates

import veneer_fastapi
from veneer_fastapi import Config

README = (Path(__file__).parents[1] / "README.md").read_text(encoding="utf-8")
URL = '"postgresql+psycopg://app@db/app"'

DATA = "class PostOut(BaseModel):"
RENDER = 'return await veneer_fastapi.render(request, {"post": PostOut.model_validate(post)})'
TEMPLATE = 'template_name="page.html"'
ISLAND = "card = await veneer_fastapi.island("


def code_block(language: str, marker: str) -> str:
    """The one code block of the README in `language` that has `marker`."""
    blocks = re.findall(rf"```{language}\n(.*?)```", README, flags=re.S)
    [block] = [block for block in blocks if marker in block]
    return block


def run(code: str, names: dict[str, Any]) -> None:
    """Runs a code block of the README as a module of its own. `dont_inherit` keeps the
    `from __future__ import annotations` of this file out of it, as out of the code of an app."""
    exec(compile(code, "README.md", "exec", dont_inherit=True), names)


class Blog:
    """The app of the README: the SQLAlchemy block and one route block, with one post."""

    def __init__(self, route: str, tmp_path: Path, config: Config) -> None:
        self.app = FastAPI()
        self.app.state.veneer = config
        self.app.mount("/static", StaticFiles(directory=tmp_path), name="static")
        # The names that the blocks above a route block import, and a module name: with no
        # `__name__`, a class of the block is in the module `builtins`, and Pydantic does not
        # read the attributes of such an object.
        self.names: dict[str, Any] = {
            "__name__": "readme",
            "app": self.app,
            "Jinja2Templates": Jinja2Templates,
            "Request": Request,
            "veneer_fastapi": veneer_fastapi,
        }
        database = repr(f"sqlite+aiosqlite:///{tmp_path / 'blog.sqlite3'}")
        run(code_block("python", DATA).replace(URL, database), self.names)
        run(code_block("python", route), self.names)

    async def __aenter__(self) -> httpx.AsyncClient:
        names = self.names
        async with names["engine"].begin() as connection:
            await connection.run_sync(names["Base"].metadata.create_all)
        async with names["Session"]() as session:
            session.add(names["Post"](id=1, title="Hello", author_email="ada@example.com"))
            await session.commit()
        transport = httpx.ASGITransport(app=self.app)
        self.client = httpx.AsyncClient(transport=transport, base_url="http://test")
        return self.client

    async def __aexit__(self, *error: object) -> None:
        await self.client.aclose()
        await self.names["engine"].dispose()


def templates(**files: str) -> Jinja2Templates:
    return Jinja2Templates(env=jinja2.Environment(loader=jinja2.DictLoader(files), autoescape=True))


@pytest.fixture
def config(sidecar):
    return Config(sidecar_url=sidecar.url, timeout=1)


PROPS = {"post": {"id": 1, "title": "Hello"}}
"""The props of the post: the fields of `PostOut`, with no `author_email`."""


@pytest.mark.anyio
async def test_the_route_sends_the_public_fields_of_the_post_as_props(tmp_path, config, sidecar):
    sidecar.answer_result(state={"url": "/posts/1", "props": PROPS})
    async with Blog(RENDER, tmp_path, config) as client:
        response = await client.get("/posts/1")
        missing = await client.get("/posts/2")
    assert response.status_code == 200
    assert "<main><h1>Post 1</h1></main>" in response.text
    [request] = sidecar.requests
    assert request.json()["url"] == "/posts/1"
    assert request.json()["props"] == PROPS
    assert missing.status_code == 404


@pytest.mark.anyio
async def test_the_template_route_renders_the_page_template_of_the_readme(
    tmp_path, config, sidecar
):
    result = sidecar.answer_result(state={"url": "/posts/1", "props": PROPS})
    blog = Blog(TEMPLATE, tmp_path, config)
    blog.names["templates"] = templates(**{"page.html": code_block("jinja", "veneer_state")})
    async with blog as client:
        response = await client.get("/posts/1")
    assert response.status_code == 200
    assert f'<div id="veneer-root">{result["body"]}</div>' in response.text
    assert '<link rel="stylesheet" href="http://test/static/app.css">' in response.text
    assert sidecar.requests[0].json()["props"] == PROPS


@pytest.mark.anyio
async def test_the_island_route_renders_the_island_in_the_template(tmp_path, config, sidecar):
    html = '<div data-veneer-island="PostCard">card</div>'
    sidecar.answer_json(200, {"status": 200, "html": html})
    blog = Blog(ISLAND, tmp_path, config)
    blog.names["templates"] = templates(**{"post.html": code_block("jinja", "{{ card }}")})
    async with blog as client:
        response = await client.get("/posts/1")
    assert response.text == f"<h1>Hello</h1>\n{html}"
    assert sidecar.requests[0].json()["props"] == PROPS
