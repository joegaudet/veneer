"""The page document, the paths, the forwarded headers and the config.

`document()` must give the bytes of `pageHtml()` of `@veneer-ts/ssr` (packages/ssr/src/page.ts).
The test reads the shared cases of @veneer-ts/ssr (packages/ssr/tests/fixtures/page-html.json):
Node, Ruby and Python give the same bytes for each case. The env var VENEER_ROOT sets the root of
the monorepo. The other expected documents come from the built package. To make them again, run
Node 24 in the root of the monorepo after `pnpm build`:

    node -e "import('./packages/ssr/dist/index.js').then(m => console.log(JSON.stringify(
      m.pageHtml({ head: '', body: '', state: { url: '/', props: {} } }, { rootId: 'x' }))))"
"""

import datetime
import json
import os
from pathlib import Path

import anyio
import pytest

from veneer import (
    DEFAULT_SIDECAR_URL,
    Assets,
    Client,
    Config,
    Page,
    document,
    forwarded_headers,
    is_path,
)
from veneer.aio import AsyncClient

ROOT = Path(os.environ.get("VENEER_ROOT") or Path(__file__).resolve().parents[3])
SHARED_FIXTURE = ROOT / "packages" / "ssr" / "tests" / "fixtures" / "page-html.json"
SHARED_CASES = json.loads(SHARED_FIXTURE.read_text(encoding="utf-8"))

HEAD = (
    '<!DOCTYPE html>\n<html>\n  <head>\n    <meta charset="utf-8">\n'
    '    <meta name="viewport" content="width=device-width, initial-scale=1">\n'
)


def test_the_shared_fixture_has_cases():
    assert len(SHARED_CASES) >= 4


@pytest.mark.parametrize("case", SHARED_CASES, ids=lambda case: case["name"])
def test_the_shared_cases_of_page_html(case):
    page = Page(200, case["page"]["head"], case["page"]["body"], case["page"]["state"])
    options = case["options"]
    html = document(
        page, assets=options.get("assets"), lang=options.get("lang"), root_id=options.get("rootId")
    )
    assert html.encode("utf-8") == case["html"].encode("utf-8")


CASES = [
    pytest.param(
        Page(200, "", "", {"url": "/posts/1", "props": {"a": 1}}),
        {"root_id": "veneer-root"},
        HEAD + "  </head>\n"
        '  <body><div id="veneer-root"></div><script type="application/json" id="veneer-state">'
        '{"url":"/posts/1","props":{"a":1}}</script></body>\n</html>\n',
        id="the fallback with a root id",
    ),
    pytest.param(
        Page(
            200,
            "<title>Post 1</title>",
            "<main><h1>Post 1</h1></main>",
            {"url": "/posts/1", "props": {"post": {"title": "</script>"}}},
        ),
        {"root_id": "veneer-root"},
        HEAD + "    <title>Post 1</title>\n  </head>\n"
        '  <body><div id="veneer-root"><main><h1>Post 1</h1></main></div>'
        '<script type="application/json" id="veneer-state">'
        '{"url":"/posts/1","props":{"post":{"title":"\\u003c/script\\u003e"}}}</script></body>\n'
        "</html>\n",
        id="the default template of veneer-django",
    ),
    pytest.param(
        Page(200, "", "<p>x</p>", {"url": "/", "props": {}}),
        {
            "assets": {
                "head": '<link rel="icon" href="/i.ico">',
                "body": '<script src="/x.js"></script>',
            }
        },
        HEAD + '    <link rel="icon" href="/i.ico">\n  </head>\n'
        '  <body><p>x</p><script type="application/json" id="veneer-state">'
        '{"url":"/","props":{}}</script><script src="/x.js"></script></body>\n</html>\n',
        id="the head and the body of the assets",
    ),
]


@pytest.mark.parametrize(("page", "options", "expected"), CASES)
def test_the_document_has_the_bytes_of_page_html(page, options, expected):
    assert document(page, **options).encode("utf-8") == expected.encode("utf-8")


def test_the_assets_can_be_a_mapping_or_assets():
    page = Page(200, "<title>x</title>", "", {"url": "/", "props": {}})
    values = {"styles": ["/a.css"], "scripts": ("/a.js",), "head": "<x>", "body": "<y>"}
    assert document(page, assets=values) == document(page, assets=Assets(**values))
    assert Assets(**values) == Assets(("/a.css",), ("/a.js",), "<x>", "<y>")


@pytest.mark.parametrize(
    ("assets", "error"),
    [
        ({"scirpts": ["/a.js"]}, TypeError),
        ({"styles": "/a.css"}, TypeError),
        ({"scripts": [1]}, TypeError),
        ({"head": None}, TypeError),
        ({"body": ["<x>"]}, TypeError),
        (["/a.js"], TypeError),
    ],
)
def test_assets_that_are_not_valid_are_an_error(assets, error):
    page = Page(200, "", "", {"url": "/", "props": {}})
    with pytest.raises(error):
        document(page, assets=assets)
    with pytest.raises(error):
        Config(assets=assets)


class DateEncoder(json.JSONEncoder):
    def default(self, o):
        if isinstance(o, datetime.date):
            return o.isoformat()
        return super().default(o)


def test_the_document_writes_the_state_with_the_encoder():
    page = Page(200, "", "", {"url": "/", "props": {"at": datetime.date(2026, 12, 5)}})
    assert '{"url":"/","props":{"at":"2026-12-05"}}' in document(page, encoder=DateEncoder)


@pytest.mark.parametrize("url", ["/", "/posts/1", "/posts/1?tab=a&b=c", "/caf%C3%A9", "/a#b"])
def test_a_path_on_this_site(url):
    assert is_path(url)


@pytest.mark.parametrize(
    "url",
    [
        "",
        "posts",
        "//evil.example/x",
        "/\\evil.example",
        "https://evil.example/",
        "/a b",
        "/a\nb",
        "/a\tb",
        "/a\x00b",
        "/a\x7fb",
        "/a\u2028b",
    ],
)
def test_not_a_path_on_this_site(url):
    assert not is_path(url)


class CaseInsensitive(dict):
    """A mapping that finds a name in any case, as the headers of Django and Starlette do."""

    def get(self, key, default=None):
        for name, value in self.items():
            if name.lower() == key.lower():
                return value
        return default


def test_forwarded_headers_gives_only_the_names_in_lower_case():
    headers = CaseInsensitive(
        {"Accept-Language": "fr", "Cookie": "sessionid=secret", "X-Request-Id": "abc"}
    )
    assert forwarded_headers(headers, ["accept-language"]) == {"accept-language": "fr"}
    assert forwarded_headers(headers, ["X-Request-Id", "Authorization"]) == {"x-request-id": "abc"}


def test_forwarded_headers_with_a_dict_of_lower_case_names():
    assert forwarded_headers({"accept-language": "fr"}, ["Accept-Language"]) == {
        "accept-language": "fr"
    }


def test_the_config_defaults(monkeypatch):
    monkeypatch.delenv("VENEER_URL", raising=False)
    monkeypatch.delenv("VENEER_TOKEN", raising=False)
    config = Config()
    assert config.sidecar_url == DEFAULT_SIDECAR_URL == "http://127.0.0.1:4300"
    assert config.timeout == 2
    assert config.forward_headers == ("accept-language",)
    assert config.fallback is True
    assert config.assets == Assets()
    assert config.lang is None
    assert config.root_id is None
    assert config.encoder is None
    assert config.token is None


def test_the_env_var_veneer_token_sets_the_default_token(monkeypatch):
    monkeypatch.setenv("VENEER_TOKEN", "env-token-0123456789abcdef0123456789")
    assert Config().token == "env-token-0123456789abcdef0123456789"
    assert Config(token="a-token-0123456789abcdef0123456789").token == (
        "a-token-0123456789abcdef0123456789"
    )
    monkeypatch.setenv("VENEER_TOKEN", "")
    assert Config().token is None


def test_the_repr_of_the_config_does_not_show_the_token():
    config = Config(token="a-secret-token-0123456789abcdef0123")
    assert "a-secret-token-0123456789abcdef0123" not in repr(config)


def test_the_clients_of_the_config_send_its_token(sidecar):
    config = Config(sidecar_url=sidecar.url, timeout=1, token="a-token-0123456789abcdef0123456789")
    sidecar.answer_result()
    config.client().render("/")
    anyio.run(lambda: config.async_client().render("/"))
    assert [received.headers.get("authorization") for received in sidecar.requests] == [
        "Bearer a-token-0123456789abcdef0123456789"
    ] * 2


def test_the_env_var_veneer_url_sets_the_default_sidecar_url(monkeypatch):
    monkeypatch.setenv("VENEER_URL", "http://10.0.0.5:4300")
    assert Config().sidecar_url == "http://10.0.0.5:4300"
    assert Config(sidecar_url="http://127.0.0.1:9000").sidecar_url == "http://127.0.0.1:9000"


def test_the_config_writes_the_forward_headers_in_lower_case():
    config = Config(forward_headers=["Accept-Language", "X-Request-Id"])
    assert config.forward_headers == ("accept-language", "x-request-id")


def test_the_config_keeps_the_assets_as_assets():
    config = Config(assets={"scripts": ["/assets/app.js"]}, lang="en", root_id="veneer-root")
    assert config.assets == Assets(scripts=("/assets/app.js",))
    assert hash(config) == hash(
        Config(assets=Assets(scripts=["/assets/app.js"]), lang="en", root_id="veneer-root")
    )


def test_forward_headers_must_be_a_list_of_names_not_a_str():
    with pytest.raises(TypeError, match="forward_headers"):
        Config(forward_headers="accept-language")


def test_the_config_makes_the_clients():
    config = Config(sidecar_url="http://127.0.0.1:9000", timeout=0.5, encoder=DateEncoder)
    for client in (config.client(), config.async_client()):
        assert (client.url, client.timeout, client.encoder) == (
            "http://127.0.0.1:9000",
            0.5,
            DateEncoder,
        )
    assert isinstance(config.client(), Client)
    assert isinstance(config.async_client(), AsyncClient)
