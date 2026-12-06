"""The state script and the island markup that veneer-fastapi writes must be byte-identical to
`stateScript()` and `islandMarkup()` of `@veneer-ts/ssr`.

The adapter writes the state script in each page, and the island markup in the fallback of an
island. The fixtures are the fixtures of the core package (test_state.py and test_island.py in
python/veneer-core/tests) and of the Django package. Each expected string comes from the built
package. To make them again, run Node 24 in the root of the monorepo after `pnpm build`:

    node -e "import('./packages/ssr/dist/index.js').then(m => console.log(JSON.stringify(
      m.stateScript({ url: '/', props: { a: '</script>& ' } }))))"

The props go through `jsonable_encoder` of FastAPI. For the values of the fixtures (strings,
integers, booleans, null, arrays and objects), it gives the same values.
"""

from __future__ import annotations

import pytest
from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse
from fastapi.testclient import TestClient

import veneer_fastapi
from veneer_fastapi import Config

OPEN = '<script type="application/json" id="veneer-state">'
CLOSE = "</script>"

STATE_FIXTURES = [
    pytest.param(
        {"url": "/", "props": {}},
        OPEN + '{"url":"/","props":{}}' + CLOSE,
        id="empty props",
    ),
    pytest.param(
        {"url": "/", "props": {"a": "</script>& "}},
        OPEN + '{"url":"/","props":{"a":"\\u003c/script\\u003e\\u0026 "}}' + CLOSE,
        id="a prop that tries to end the tag",
    ),
    pytest.param(
        {
            "url": "/posts/1?tab=comments",
            "props": {
                "post": {
                    "id": 1,
                    "title": "Hello",
                    "tags": ["a", "b"],
                    "draft": False,
                    "author": None,
                }
            },
        },
        OPEN
        + '{"url":"/posts/1?tab=comments","props":{"post":{"id":1,"title":"Hello",'
        + '"tags":["a","b"],"draft":false,"author":null}}}'
        + CLOSE,
        id="a post",
    ),
    pytest.param(
        {
            "url": "/x",
            "props": {
                "s": "<!-- a > b && c -->",
                "u": "\u2028\u2029",
                "e": "caf\u00e9 \u65e5\u672c \U0001f600",
                "q": '"quote" \\ back\nline\ttab',
                "ctl": "\x01\x1f\x7f",
            },
        },
        OPEN
        + '{"url":"/x","props":{"s":"\\u003c!-- a \\u003e b \\u0026\\u0026 c --\\u003e",'
        + '"u":"\\u2028\\u2029","e":"caf\u00e9 \u65e5\u672c \U0001f600",'
        + '"q":"\\"quote\\" \\\\ back\\nline\\ttab","ctl":"\\u0001\\u001f\x7f"}}'
        + CLOSE,
        id="unsafe and non-ASCII characters",
    ),
    pytest.param(
        {
            "url": "/n",
            "props": {
                "n": [0, -1, 42, 1234567890],
                "b": [True, False],
                "z": None,
                "nested": {"a": [{"b": {"c": []}}], "d": {}},
            },
        },
        OPEN
        + '{"url":"/n","props":{"n":[0,-1,42,1234567890],"b":[true,false],"z":null,'
        + '"nested":{"a":[{"b":{"c":[]}}],"d":{}}}}'
        + CLOSE,
        id="integers, booleans, null and nested values",
    ),
    pytest.param(
        {"url": "/s", "props": {"lone": "a\ud800b\udfff", "pair": "\U0001f600"}},
        OPEN + '{"url":"/s","props":{"lone":"a\\ud800b\\udfff","pair":"\U0001f600"}}' + CLOSE,
        id="lone surrogates",
    ),
]


ISLAND_FIXTURES = [
    pytest.param(
        "PostCard",
        {"post": {"title": "Hello", "tags": ["a", "b"]}},
        "<article><h1>Hello</h1></article>",
        '<div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>'
        '{"post":{"title":"Hello","tags":["a","b"]}}</script>'
        "<div data-veneer-root><article><h1>Hello</h1></article></div></div>",
        id="a post card",
    ),
    pytest.param(
        "PostCard",
        {},
        "",
        '<div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>'
        "{}</script><div data-veneer-root></div></div>",
        id="an empty body and no props",
    ),
    pytest.param(
        "Comment",
        {"html": "</script><!-- <b>&amp;</b> -->", "lines": "a\u2028b\u2029c"},
        "",
        '<div data-veneer-island="Comment"><script type="application/json" data-veneer-props>'
        '{"html":"\\u003c/script\\u003e\\u003c!-- \\u003cb\\u003e\\u0026amp;\\u003c/b\\u003e'
        ' --\\u003e","lines":"a\\u2028b\\u2029c"}</script>'
        "<div data-veneer-root></div></div>",
        id="props that try to close the script tag",
    ),
    pytest.param(
        "Card",
        {
            "quote": '"q"',
            "backslash": "a\\b",
            "slash": "a/b",
            "controls": "\x00\x01\b\t\n\x0b\x0c\r\x1f",
            "delete": "\x7f",
            "accents": "caf\u00e9",
            "cjk": "\u65e5\u672c\u8a9e",
            "emoji": "\U0001f600",
        },
        "<p>caf\u00e9 \u65e5\u672c\u8a9e \U0001f600</p>",
        '<div data-veneer-island="Card"><script type="application/json" data-veneer-props>'
        '{"quote":"\\"q\\"","backslash":"a\\\\b","slash":"a/b",'
        '"controls":"\\u0000\\u0001\\b\\t\\n\\u000b\\f\\r\\u001f","delete":"\x7f",'
        '"accents":"caf\u00e9","cjk":"\u65e5\u672c\u8a9e","emoji":"\U0001f600"}</script>'
        "<div data-veneer-root><p>caf\u00e9 \u65e5\u672c\u8a9e \U0001f600</p></div></div>",
        id="escapes and Unicode",
    ),
    pytest.param(
        "Table",
        {
            "string": "text",
            "zero": 0,
            "negative": -42,
            "large": 9007199254740991,
            "yes": True,
            "no": False,
            "none": None,
            "list": [1, "two", [3], {"four": 4}],
            "empty_list": [],
            "empty_object": {},
            "nested": {"a": {"b": {"c": "d"}}},
        },
        "<table></table>",
        '<div data-veneer-island="Table"><script type="application/json" data-veneer-props>'
        '{"string":"text","zero":0,"negative":-42,"large":9007199254740991,"yes":true,'
        '"no":false,"none":null,"list":[1,"two",[3],{"four":4}],"empty_list":[],'
        '"empty_object":{},"nested":{"a":{"b":{"c":"d"}}}}</script>'
        "<div data-veneer-root><table></table></div></div>",
        id="nested props and each JSON type",
    ),
    pytest.param(
        "x9.Y_z-w",
        {"n": 1},
        "<span>1</span>",
        '<div data-veneer-island="x9.Y_z-w"><script type="application/json" data-veneer-props>'
        '{"n":1}</script><div data-veneer-root><span>1</span></div></div>',
        id="a name with each kind of character",
    ),
    pytest.param(
        "Note",
        {"text": "a & b"},
        '<p class="note">a &amp; b</p><!-- end -->',
        '<div data-veneer-island="Note"><script type="application/json" data-veneer-props>'
        '{"text":"a \\u0026 b"}</script>'
        '<div data-veneer-root><p class="note">a &amp; b</p><!-- end --></div></div>',
        id="the body is HTML, as it is",
    ),
]


@pytest.fixture
def app(refused_url):
    """An app with no sidecar, so each page and each island is the fallback. The props of a
    request are in the `props` attribute of the app state.
    """
    app = FastAPI()
    app.state.veneer = Config(sidecar_url=refused_url)

    @app.get("/island/{name}")
    async def island(request: Request, name: str) -> HTMLResponse:
        return HTMLResponse(await veneer_fastapi.island(request, name, app.state.props))

    @app.get("/{path:path}")
    async def page(request: Request) -> HTMLResponse:
        return await veneer_fastapi.render(request, app.state.props)

    return app


@pytest.mark.parametrize(("state", "expected"), STATE_FIXTURES)
def test_the_state_script_of_the_page_is_byte_identical(app, state, expected):
    app.state.props = state["props"]
    with TestClient(app) as client:
        response = client.get(state["url"])
    assert response.request.url.raw_path.decode() == state["url"]
    assert expected.encode("utf-8") in response.content


@pytest.mark.parametrize(("name", "props", "body", "expected"), ISLAND_FIXTURES)
def test_the_markup_of_the_fallback_is_byte_identical(app, name, props, body, expected):
    if body:
        # The sidecar writes the markup with a body. The fallback has no body: change the
        # expected markup of the fixture to an empty `data-veneer-root` element.
        expected = expected.replace(
            f"<div data-veneer-root>{body}</div>", "<div data-veneer-root></div>"
        )
    app.state.props = props
    with TestClient(app) as client:
        response = client.get(f"/island/{name}")
    assert response.content == expected.encode("utf-8")
