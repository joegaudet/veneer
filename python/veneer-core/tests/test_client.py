"""The two clients against a real HTTP server on 127.0.0.1 (the fake sidecar of conftest.py).

Each test runs with the sync client (`veneer.Client`) and with the async client
(`veneer.aio.AsyncClient`). The Django package has the same tests for its client
(python/veneer-django/tests/test_client.py).
"""

import datetime
import decimal
import json
import traceback

import anyio
import pytest

from veneer import Client, RenderError, Result, Unavailable, VeneerError
from veneer.aio import AsyncClient


class Blocking:
    """The async client with the methods of the sync client: each call runs in `anyio.run`."""

    def __init__(self, client: AsyncClient) -> None:
        self.client = client
        self.url = client.url
        self.timeout = client.timeout
        self.encoder = client.encoder

    def render(self, *args, **kwargs):
        return anyio.run(lambda: self.client.render(*args, **kwargs))

    def island(self, *args, **kwargs):
        return anyio.run(lambda: self.client.island(*args, **kwargs))

    def healthy(self):
        return anyio.run(self.client.healthy)


@pytest.fixture(params=["sync", "async"])
def make(request):
    """Makes a client: `make(url, timeout=..., encoder=...)`."""
    if request.param == "sync":
        return Client
    return lambda *args, **kwargs: Blocking(AsyncClient(*args, **kwargs))


@pytest.fixture
def client(make, sidecar):
    return make(sidecar.url, timeout=1)


class DecimalEncoder(json.JSONEncoder):
    def default(self, o):
        if isinstance(o, (decimal.Decimal, datetime.date)):
            return str(o)
        return super().default(o)


def test_200_gives_a_result(client, sidecar):
    sent = sidecar.answer_result(headers={"cache-control": "no-store"})
    result = client.render("/posts/1", {"accept-language": "fr"}, {"post": {"id": 1}})
    assert result == Result(
        status=200,
        head=sent["head"],
        body=sent["body"],
        headers={"cache-control": "no-store"},
        state=sent["state"],
    )


def test_the_request_is_a_post_of_json_to_render(client, sidecar):
    sidecar.answer_result()
    client.render("/posts/1?tab=comments", {"accept-language": "fr"}, {"post": {"id": 1}})
    [received] = sidecar.requests
    assert received.method == "POST"
    assert received.path == "/render"
    assert received.headers["content-type"] == "application/json"
    assert received.json() == {
        "url": "/posts/1?tab=comments",
        "headers": {"accept-language": "fr"},
        "props": {"post": {"id": 1}},
    }


def test_a_slash_at_the_end_of_the_sidecar_url_is_ignored(make, sidecar):
    sidecar.answer_result()
    make(sidecar.url + "/").render("/", {}, {})
    assert sidecar.requests[0].path == "/render"


def test_the_defaults(make):
    client = make()
    assert client.url == "http://127.0.0.1:4300"
    assert client.timeout == 2
    assert client.encoder is None


def test_headers_and_props_are_empty_by_default(client, sidecar):
    sidecar.answer_result()
    client.render("/")
    assert sidecar.requests[0].json() == {"url": "/", "headers": {}, "props": {}}


def test_the_props_use_the_encoder_of_the_client(make, sidecar):
    sidecar.answer_result()
    client = make(sidecar.url, encoder=DecimalEncoder)
    client.render("/", {}, {"at": datetime.date(2026, 12, 5), "price": decimal.Decimal("9.50")})
    assert sidecar.requests[0].json()["props"] == {"at": "2026-12-05", "price": "9.50"}


def test_props_that_json_does_not_know_are_an_error_and_send_no_request(client, sidecar):
    with pytest.raises(TypeError):
        client.render("/", {}, {"price": decimal.Decimal("9.50")})
    assert sidecar.requests == []


def test_302_gives_a_result_with_the_location(client, sidecar):
    sidecar.answer_result(
        status=302,
        head="",
        body="",
        headers={"location": "/posts/2"},
        state={"url": "/posts/2", "props": {}},
    )
    result = client.render("/posts/old", {}, {})
    assert result.status == 302
    assert result.headers == {"location": "/posts/2"}
    assert result.body == ""


def test_400_raises_a_render_error_with_the_message_of_the_sidecar(client, sidecar):
    message = 'url must be a path on this site, for example "/posts/1"'
    sidecar.answer_json(400, {"error": message})
    with pytest.raises(RenderError) as raised:
        client.render("/", {}, {})
    assert str(raised.value) == message
    assert raised.value.status == 400


def test_413_raises_a_render_error(client, sidecar):
    sidecar.answer_json(413, {"error": "the body is too large"})
    with pytest.raises(RenderError, match="the body is too large"):
        client.render("/", {}, {})


def test_500_raises_unavailable(client, sidecar):
    sidecar.answer_json(500, {"error": "the render failed"})
    with pytest.raises(Unavailable, match="the render failed"):
        client.render("/", {}, {})


def test_a_refused_connection_raises_unavailable(make, refused_url):
    with pytest.raises(Unavailable, match="not available") as raised:
        make(refused_url).render("/", {}, {})
    assert raised.value.status is None


def test_a_timeout_raises_unavailable(make, sidecar):
    sidecar.hold = True
    sidecar.answer_result()
    with pytest.raises(Unavailable, match="time"):
        make(sidecar.url, timeout=0.2).render("/", {}, {})


@pytest.mark.parametrize("status", [200, 500])
def test_an_answer_that_stops_before_its_end_raises_unavailable(client, sidecar, status):
    sidecar.answer_json(status, {"error": "the render failed"})
    sidecar.missing_bytes = 10
    with pytest.raises(Unavailable):
        client.render("/", {}, {})


def test_an_answer_that_is_not_a_render_result_raises_unavailable(client, sidecar):
    sidecar.answer_json(200, {"status": "200"})
    with pytest.raises(Unavailable, match="render result"):
        client.render("/", {}, {})


def test_an_answer_that_is_not_json_raises_unavailable(client, sidecar):
    sidecar.reply = (200, "text/html", b"<html>")
    with pytest.raises(Unavailable, match="render result"):
        client.render("/", {}, {})


def test_the_client_does_not_use_an_http_proxy(client, sidecar, refused_url, monkeypatch):
    # The sidecar is on a private address. A proxy must not get the props.
    for name in ("no_proxy", "NO_PROXY"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("http_proxy", refused_url)
    monkeypatch.setenv("HTTP_PROXY", refused_url)
    sidecar.answer_result()
    assert client.render("/", {}, {}).status == 200


def test_healthy_is_true_when_the_sidecar_answers_ok(client, sidecar):
    sidecar.reply = (200, "text/plain; charset=utf-8", b"ok")
    assert client.healthy() is True
    assert sidecar.requests[0].method == "GET"
    assert sidecar.requests[0].path == "/health"


def test_healthy_is_false_when_the_sidecar_is_not_available(make, refused_url):
    assert make(refused_url).healthy() is False


def test_healthy_is_false_on_a_500(client, sidecar):
    sidecar.answer_json(500, {"error": "the render failed"})
    assert client.healthy() is False


ISLAND_HTML = (
    '<div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>'
    '{"post":{"title":"Post 1"}}</script>'
    "<div data-veneer-root><article>Post 1</article></div></div>"
)


def test_island_posts_the_island_request_as_json(client, sidecar):
    sidecar.answer_json(200, {"status": 200, "html": ISLAND_HTML})
    client.island("PostCard", {"post": {"title": "Post 1"}}, {"accept-language": "fr"})
    [received] = sidecar.requests
    assert received.method == "POST"
    assert received.path == "/island"
    assert received.headers["content-type"] == "application/json"
    assert received.json() == {
        "name": "PostCard",
        "props": {"post": {"title": "Post 1"}},
        "headers": {"accept-language": "fr"},
    }


def test_island_props_and_headers_are_empty_by_default(client, sidecar):
    sidecar.answer_json(200, {"status": 200, "html": ISLAND_HTML})
    client.island("PostCard")
    assert sidecar.requests[0].json() == {"name": "PostCard", "props": {}, "headers": {}}


def test_island_returns_the_markup_of_the_sidecar(client, sidecar):
    sidecar.answer_json(200, {"status": 200, "html": ISLAND_HTML})
    assert client.island("PostCard", {"post": {"title": "Post 1"}}) == ISLAND_HTML


def test_island_props_use_the_encoder_of_the_client(make, sidecar):
    sidecar.answer_json(200, {"status": 200, "html": ISLAND_HTML})
    make(sidecar.url, encoder=DecimalEncoder).island("PostCard", {"price": decimal.Decimal("9.50")})
    assert sidecar.requests[0].json()["props"] == {"price": "9.50"}


def test_island_400_raises_a_render_error(client, sidecar):
    sidecar.answer_json(400, {"error": "props must be an object"})
    with pytest.raises(RenderError) as raised:
        client.island("PostCard")
    assert str(raised.value) == "props must be an object"
    assert raised.value.status == 400


def test_island_404_for_an_unknown_island_raises_a_render_error(client, sidecar):
    sidecar.answer_json(404, {"error": "no island Nope"})
    with pytest.raises(RenderError) as raised:
        client.island("Nope")
    assert str(raised.value) == "no island Nope"
    assert raised.value.status == 404


def test_island_500_raises_unavailable(client, sidecar):
    sidecar.answer_json(500, {"error": "the render failed"})
    with pytest.raises(Unavailable, match="the render failed") as raised:
        client.island("PostCard")
    assert raised.value.status == 500


def test_island_a_refused_connection_raises_unavailable(make, refused_url):
    with pytest.raises(Unavailable, match="not available"):
        make(refused_url).island("PostCard")


def test_island_a_timeout_raises_unavailable(make, sidecar):
    sidecar.hold = True
    sidecar.answer_json(200, {"status": 200, "html": ISLAND_HTML})
    with pytest.raises(Unavailable, match="time"):
        make(sidecar.url, timeout=0.2).island("PostCard")


def test_island_an_answer_that_stops_before_its_end_raises_unavailable(client, sidecar):
    sidecar.answer_json(200, {"status": 200, "html": ISLAND_HTML})
    sidecar.missing_bytes = 10
    with pytest.raises(Unavailable):
        client.island("PostCard")


@pytest.mark.parametrize(
    "answer",
    [
        {"status": 200},
        {"status": 200, "html": 1},
        {"html": ISLAND_HTML},
        {"status": "200", "html": ISLAND_HTML},
        {"status": True, "html": ISLAND_HTML},
        [ISLAND_HTML],
    ],
)
def test_island_an_answer_that_is_not_an_island_result_raises_unavailable(client, sidecar, answer):
    sidecar.answer_json(200, answer)
    with pytest.raises(Unavailable, match="island result"):
        client.island("PostCard")


def test_island_an_answer_that_is_not_json_raises_unavailable(client, sidecar):
    sidecar.reply = (200, "text/html", b"<div></div>")
    with pytest.raises(Unavailable, match="island result"):
        client.island("PostCard")


def test_island_an_invalid_name_is_an_error_and_sends_no_request(client, sidecar):
    with pytest.raises(ValueError, match="'Post Card'"):
        client.island("Post Card")
    assert sidecar.requests == []


def test_island_props_that_are_not_a_mapping_are_an_error_and_send_no_request(client, sidecar):
    with pytest.raises(TypeError):
        client.island("PostCard", [1, 2])
    assert sidecar.requests == []


def test_island_does_not_use_an_http_proxy(client, sidecar, refused_url, monkeypatch):
    for name in ("no_proxy", "NO_PROXY"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("http_proxy", refused_url)
    monkeypatch.setenv("HTTP_PROXY", refused_url)
    sidecar.answer_json(200, {"status": 200, "html": ISLAND_HTML})
    assert client.island("PostCard") == ISLAND_HTML


TOKEN = "python-test-token-0123456789abcdef0123"
NO_TOKEN = (
    "the sidecar answered 401: the client has no token. Give the client the token of the sidecar."
)
BAD_TOKEN = (
    "the sidecar answered 401: the token of the client is incorrect. "
    "Give the client the token of the sidecar."
)


def test_the_token_goes_in_the_authorization_header_of_each_request(make, sidecar):
    client = make(sidecar.url, timeout=1, token=TOKEN)
    sidecar.answer_result()
    client.render("/")
    sidecar.answer_json(200, {"status": 200, "html": ISLAND_HTML})
    client.island("PostCard")
    client.healthy()
    assert [
        (received.path, received.headers.get("authorization")) for received in sidecar.requests
    ] == [
        ("/render", f"Bearer {TOKEN}"),
        ("/island", f"Bearer {TOKEN}"),
        ("/health", f"Bearer {TOKEN}"),
    ]


def test_no_token_and_an_empty_token_send_no_authorization_header(make, sidecar):
    sidecar.answer_result()
    make(sidecar.url).render("/")
    make(sidecar.url, token=None).render("/")
    make(sidecar.url, token="").render("/")
    assert [received.headers.get("authorization") for received in sidecar.requests] == [None] * 3


@pytest.mark.parametrize("call", ["render", "island"])
def test_a_401_raises_a_render_error_that_tells_that_the_client_has_no_token(client, sidecar, call):
    sidecar.answer_json(401, {"error": "unauthorized"})
    with pytest.raises(RenderError) as raised:
        client.render("/") if call == "render" else client.island("PostCard")
    assert str(raised.value) == NO_TOKEN
    assert raised.value.status == 401


@pytest.mark.parametrize("call", ["render", "island"])
def test_a_401_raises_a_render_error_that_tells_that_the_token_is_incorrect(make, sidecar, call):
    sidecar.answer_json(401, {"error": "unauthorized"})
    client = make(sidecar.url, timeout=1, token=TOKEN)
    with pytest.raises(RenderError) as raised:
        client.render("/") if call == "render" else client.island("PostCard")
    assert str(raised.value) == BAD_TOKEN
    assert raised.value.status == 401
    assert TOKEN not in "".join(traceback.format_exception(raised.value))


def test_no_error_message_has_the_token(make, sidecar, refused_url):
    errors = []
    with pytest.raises(Unavailable) as raised:
        make(refused_url, token=TOKEN).render("/")
    errors.append(raised.value)
    sidecar.answer_json(500, {"error": "the render failed"})
    with pytest.raises(Unavailable) as raised:
        make(sidecar.url, timeout=1, token=TOKEN).render("/")
    errors.append(raised.value)
    for error in errors:
        assert TOKEN not in "".join(traceback.format_exception(error))


@pytest.mark.parametrize(
    ("token", "kind"),
    [
        (f"{TOKEN} x", ValueError),
        (f"{TOKEN}\n", ValueError),
        (f"{TOKEN}é", ValueError),
        (7, TypeError),
    ],
    ids=["space", "line break", "not ascii", "not a string"],
)
def test_a_token_that_is_not_visible_ascii_is_an_error_that_does_not_show_it(make, token, kind):
    with pytest.raises(kind) as raised:
        make("http://127.0.0.1:4300", token=token)
    assert (
        str(raised.value) == "the token must be a string of visible ASCII characters, with no space"
    )


def test_the_errors_are_veneer_errors():
    assert issubclass(Unavailable, VeneerError)
    assert issubclass(RenderError, VeneerError)
