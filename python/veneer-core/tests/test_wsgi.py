"""`veneer.wsgi` with `wsgiref`: `validator()` checks each call against PEP 3333, and one test
sends real HTTP requests to `wsgiref.simple_server`.
"""

from __future__ import annotations

import http.client
import logging
import threading
from dataclasses import dataclass
from socketserver import ThreadingMixIn
from typing import Any
from wsgiref.simple_server import WSGIRequestHandler, WSGIServer, make_server
from wsgiref.util import setup_testing_defaults
from wsgiref.validate import validator

import pytest

import veneer.wsgi
from veneer import Config, RenderError, Unavailable, UnsafeRedirect, document, island_markup

PROPS = {"post": {"title": "Hello", "tags": ["a", "b"]}}
ISLAND_HTML = (
    '<div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>'
    '{"post":{"title":"Hello","tags":["a","b"]}}</script>'
    "<div data-veneer-root><article>Hello</article></div></div>"
)


@dataclass
class Answer:
    status: str
    headers: dict[str, str]
    body: bytes
    #: The headers as the app gave them: a list of (name, value).
    raw: list[tuple[str, str]]

    @property
    def html(self) -> str:
        return self.body.decode("utf-8")


def call(app: Any, path: str = "/", query: str = "", **environ: Any) -> Answer:
    """Calls the WSGI app, through `validator()`, with the environ of a GET request."""
    values: dict[str, Any] = {}
    setup_testing_defaults(values)
    values.update(PATH_INFO=path, QUERY_STRING=query, **environ)
    started: dict[str, Any] = {}

    def start_response(status: str, headers: list[tuple[str, str]], exc_info: Any = None) -> Any:
        started["status"] = status
        started["headers"] = {name.lower(): value for name, value in headers}
        started["raw"] = headers
        return lambda data: None

    result = validator(app)(values, start_response)
    try:
        body = b"".join(result)
    finally:
        result.close()
    return Answer(started["status"], started["headers"], body, started["raw"])


def page_app(config: Config, props: Any = PROPS, **options: Any) -> Any:
    def app(environ: dict[str, Any], start_response: Any) -> Any:
        return veneer.wsgi.render(environ, start_response, props, config=config, **options)

    return app


@pytest.fixture
def config(sidecar):
    return Config(sidecar_url=sidecar.url, timeout=1)


@pytest.fixture
def down(refused_url):
    return Config(sidecar_url=refused_url)


def test_render_answers_the_document(config, sidecar):
    result = sidecar.answer_result()
    answer = call(page_app(config), "/posts/1")
    assert answer.status == "200 OK"
    assert answer.headers["content-type"] == "text/html; charset=utf-8"
    assert answer.headers["content-length"] == str(len(answer.body))
    page = veneer.Page(200, result["head"], result["body"], result["state"])
    assert answer.html == document(page)


def test_render_writes_the_document_options_of_the_config(sidecar):
    result = sidecar.answer_result()
    config = Config(
        sidecar_url=sidecar.url,
        assets={"styles": ["/app.css"], "scripts": ["/app.js"], "body": "<script></script>"},
        lang="en",
        root_id="veneer-root",
    )
    html = call(page_app(config)).html
    page = veneer.Page(200, result["head"], result["body"], result["state"])
    assert html == document(page, assets=config.assets, lang="en", root_id="veneer-root")
    assert '<html lang="en">' in html
    assert '    <link rel="stylesheet" href="/app.css">\n' in html
    assert '<div id="veneer-root"><main><h1>Post 1</h1></main></div>' in html


def test_render_sends_the_full_path_the_props_and_the_forward_headers(config, sidecar):
    sidecar.answer_result()
    call(
        page_app(config),
        "/posts/1",
        "tab=comments",
        HTTP_ACCEPT_LANGUAGE="fr-CA",
        HTTP_COOKIE="sessionid=secret",
        HTTP_AUTHORIZATION="Bearer secret",
    )
    assert sidecar.requests[0].json() == {
        "url": "/posts/1?tab=comments",
        "headers": {"accept-language": "fr-CA"},
        "props": PROPS,
    }


def test_the_forward_headers_of_the_config(sidecar):
    sidecar.answer_result()
    config = Config(sidecar_url=sidecar.url, forward_headers=["X-Request-Id", "Content-Type"])
    call(
        page_app(config),
        HTTP_ACCEPT_LANGUAGE="fr",
        HTTP_X_REQUEST_ID="abc",
        CONTENT_TYPE="text/plain",
    )
    assert sidecar.requests[0].json()["headers"] == {
        "x-request-id": "abc",
        "content-type": "text/plain",
    }


def test_request_url_has_the_script_name_and_escapes_the_path():
    environ: dict[str, Any] = {}
    setup_testing_defaults(environ)
    # PEP 3333: the path is the bytes of the request, decoded as latin-1.
    path = "/café x/%".encode().decode("latin-1")
    environ.update(SCRIPT_NAME="/blog", PATH_INFO=path, QUERY_STRING="q=a%20b&r=é")
    assert veneer.wsgi.request_url(environ) == "/blog/caf%C3%A9%20x/%25?q=a%20b&r=%E9"


def test_request_url_with_no_query():
    environ: dict[str, Any] = {}
    setup_testing_defaults(environ)
    environ.update(SCRIPT_NAME="", PATH_INFO="/posts/1", QUERY_STRING="")
    assert veneer.wsgi.request_url(environ) == "/posts/1"


def test_a_path_that_is_not_a_path_on_this_site_answers_404(config, sidecar):
    answer = call(page_app(config), "//evil.example/x")
    assert answer.status == "404 Not Found"
    assert sidecar.requests == []


def test_a_404_of_the_app_answers_404(config, sidecar):
    sidecar.answer_result(status=404, head="", body="<main>Not found</main>")
    answer = call(page_app(config), "/nothing")
    assert answer.status == "404 Not Found"
    assert "<main>Not found</main>" in answer.html


def test_the_status_argument_replaces_the_status_of_the_sidecar(config, sidecar):
    sidecar.answer_result()
    assert call(page_app(config, status=410)).status == "410 Gone"


def test_a_status_with_no_reason_phrase(config, sidecar):
    sidecar.answer_result(status=599)
    assert call(page_app(config)).status == "599 Unknown"


def test_the_headers_of_the_result_go_into_the_response(config, sidecar):
    sidecar.answer_result(headers={"cache-control": "no-store"})
    assert call(page_app(config)).headers["cache-control"] == "no-store"


def test_the_headers_of_the_result_do_not_replace_the_headers_of_the_body(config, sidecar):
    sidecar.answer_result(headers={"content-type": "text/plain", "content-length": "1"})
    answer = call(page_app(config))
    names = [name.lower() for name, _value in answer.raw]
    assert names.count("content-type") == names.count("content-length") == 1
    assert answer.headers["content-type"] == "text/html; charset=utf-8"
    assert answer.headers["content-length"] == str(len(answer.body))


def test_a_redirect_answers_302_with_the_location(config, sidecar):
    sidecar.answer_result(
        status=302, head="", body="", headers={"location": "/posts/2", "cache-control": "no-store"}
    )
    answer = call(page_app(config), "/posts/old")
    assert answer.status == "302 Found"
    assert answer.headers["location"] == "/posts/2"
    assert answer.headers["cache-control"] == "no-store"
    assert answer.body == b""


def test_a_redirect_that_is_not_a_path_raises(config, sidecar):
    sidecar.answer_result(status=302, head="", body="", headers={"location": "//evil.example/"})
    with pytest.raises(UnsafeRedirect):
        call(page_app(config))


def test_a_render_error_raises(config, sidecar):
    sidecar.answer_json(400, {"error": "props must be an object"})
    with pytest.raises(RenderError, match="props must be an object"):
        call(page_app(config))


def test_fallback_answers_the_document_with_an_empty_root(down, caplog):
    with caplog.at_level(logging.WARNING, logger="veneer"):
        answer = call(page_app(down), "/posts/1", "tab=a")
    assert answer.status == "200 OK"
    state = {"url": "/posts/1?tab=a", "props": PROPS}
    assert answer.html == document(veneer.Page(200, "", "", state))
    [record] = caplog.records
    assert record.name == "veneer"
    assert "The page renders in the browser" in record.getMessage()


def test_fallback_keeps_the_status_argument(down):
    assert call(page_app(down, status=404)).status == "404 Not Found"


def test_without_fallback_unavailable_goes_up(refused_url):
    with pytest.raises(Unavailable):
        call(page_app(Config(sidecar_url=refused_url, fallback=False)))


def test_the_default_config_reads_veneer_url(sidecar, monkeypatch):
    monkeypatch.setenv("VENEER_URL", sidecar.url)
    sidecar.answer_result()

    def app(environ: dict[str, Any], start_response: Any) -> Any:
        return veneer.wsgi.render(environ, start_response)

    assert call(app).status == "200 OK"
    assert sidecar.requests[0].json()["props"] == {}


def island_app(config: Config, name: str = "PostCard", props: Any = PROPS) -> Any:
    def app(environ: dict[str, Any], start_response: Any) -> Any:
        markup = veneer.wsgi.island(environ, name, props, config=config)
        html = f"<main>{markup}</main>".encode()
        start_response("200 OK", [("content-type", "text/html; charset=utf-8")])
        return [html]

    return app


def test_island_gives_the_markup_of_the_sidecar(config, sidecar):
    sidecar.answer_json(200, {"status": 200, "html": ISLAND_HTML})
    answer = call(island_app(config), "/posts/1", HTTP_ACCEPT_LANGUAGE="fr", HTTP_COOKIE="a=b")
    assert answer.html == f"<main>{ISLAND_HTML}</main>"
    assert sidecar.requests[0].json() == {
        "name": "PostCard",
        "props": PROPS,
        "headers": {"accept-language": "fr"},
    }


def test_island_fallback_gives_the_markup_with_an_empty_body(down, caplog):
    with caplog.at_level(logging.WARNING, logger="veneer"):
        answer = call(island_app(down))
    assert answer.html == f"<main>{island_markup('PostCard', PROPS, '')}</main>"
    [record] = caplog.records
    assert "The island PostCard renders in the browser" in record.getMessage()


def test_island_an_unknown_island_raises(config, sidecar):
    sidecar.answer_json(404, {"error": "no island Nope"})
    with pytest.raises(RenderError, match="no island Nope"):
        call(island_app(config, "Nope"))


class Server(ThreadingMixIn, WSGIServer):
    daemon_threads = True


class Quiet(WSGIRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        pass


def test_a_real_wsgiref_server(config, sidecar):
    sidecar.answer_result(headers={"cache-control": "no-store"})
    app = validator(page_app(config))
    with make_server("127.0.0.1", 0, app, server_class=Server, handler_class=Quiet) as server:
        thread = threading.Thread(target=server.serve_forever, args=(0.02,), daemon=True)
        thread.start()
        try:
            connection = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=5)
            connection.request("GET", "/posts/1?tab=a", headers={"Accept-Language": "fr"})
            response = connection.getresponse()
            body = response.read().decode("utf-8")
            connection.close()
        finally:
            server.shutdown()
            thread.join(5)
    assert response.status == 200
    assert response.getheader("content-type") == "text/html; charset=utf-8"
    assert response.getheader("cache-control") == "no-store"
    assert "<body><main><h1>Post 1</h1></main><script" in body
    assert sidecar.requests[0].json()["url"] == "/posts/1?tab=a"
    assert sidecar.requests[0].json()["headers"] == {"accept-language": "fr"}
