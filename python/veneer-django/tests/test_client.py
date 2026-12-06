"""The client against a real HTTP server on 127.0.0.1 (the fake sidecar of conftest.py)."""

import datetime
import decimal
import uuid

import pytest

from veneer_django import client
from veneer_django.client import RenderError, Result, Unavailable


@pytest.fixture
def veneer(settings, sidecar):
    settings.VENEER = {"SIDECAR_URL": sidecar.url, "TIMEOUT": 1}
    return settings.VENEER


def test_200_gives_a_result(veneer, sidecar):
    sent = sidecar.answer_result(headers={"cache-control": "no-store"})
    result = client.render("/posts/1", {"accept-language": "fr"}, {"post": {"id": 1}})
    assert result == Result(
        status=200,
        head=sent["head"],
        body=sent["body"],
        headers={"cache-control": "no-store"},
        state=sent["state"],
    )


def test_the_request_is_a_post_of_json_to_render(veneer, sidecar):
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


def test_a_slash_at_the_end_of_the_sidecar_url_is_ignored(settings, sidecar):
    settings.VENEER = {"SIDECAR_URL": sidecar.url + "/"}
    sidecar.answer_result()
    client.render("/", {}, {})
    assert sidecar.requests[0].path == "/render"


def test_the_props_use_the_django_json_encoder(veneer, sidecar):
    sidecar.answer_result()
    client.render(
        "/",
        {},
        {
            "at": datetime.datetime(2026, 12, 5, 9, 30, tzinfo=datetime.timezone.utc),
            "price": decimal.Decimal("9.50"),
            "id": uuid.UUID("12345678-1234-5678-1234-567812345678"),
        },
    )
    assert sidecar.requests[0].json()["props"] == {
        "at": "2026-12-05T09:30:00Z",
        "price": "9.50",
        "id": "12345678-1234-5678-1234-567812345678",
    }


def test_302_gives_a_result_with_the_location(veneer, sidecar):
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


def test_400_raises_a_render_error_with_the_message_of_the_sidecar(veneer, sidecar):
    message = 'url must be a path on this site, for example "/posts/1"'
    sidecar.answer_json(400, {"error": message})
    with pytest.raises(RenderError) as raised:
        client.render("/", {}, {})
    assert str(raised.value) == message
    assert raised.value.status == 400


def test_413_raises_a_render_error(veneer, sidecar):
    sidecar.answer_json(413, {"error": "the body is too large"})
    with pytest.raises(RenderError, match="the body is too large"):
        client.render("/", {}, {})


def test_500_raises_unavailable(veneer, sidecar):
    sidecar.answer_json(500, {"error": "the render failed"})
    with pytest.raises(Unavailable, match="the render failed"):
        client.render("/", {}, {})


def test_a_refused_connection_raises_unavailable(settings, refused_url):
    settings.VENEER = {"SIDECAR_URL": refused_url}
    with pytest.raises(Unavailable):
        client.render("/", {}, {})


def test_a_timeout_raises_unavailable(settings, sidecar):
    settings.VENEER = {"SIDECAR_URL": sidecar.url, "TIMEOUT": 0.2}
    sidecar.hold = True
    sidecar.answer_result()
    with pytest.raises(Unavailable, match="time"):
        client.render("/", {}, {})


@pytest.mark.parametrize("status", [200, 500])
def test_an_answer_that_stops_before_its_end_raises_unavailable(veneer, sidecar, status):
    sidecar.answer_json(status, {"error": "the render failed"})
    sidecar.missing_bytes = 10
    with pytest.raises(Unavailable):
        client.render("/", {}, {})


def test_an_answer_that_is_not_a_render_result_raises_unavailable(veneer, sidecar):
    sidecar.answer_json(200, {"status": "200"})
    with pytest.raises(Unavailable, match="render result"):
        client.render("/", {}, {})


def test_an_answer_that_is_not_json_raises_unavailable(veneer, sidecar):
    sidecar.reply = (200, "text/html", b"<html>")
    with pytest.raises(Unavailable, match="render result"):
        client.render("/", {}, {})


def test_the_client_does_not_use_an_http_proxy(veneer, sidecar, refused_url, monkeypatch):
    # The sidecar is on a private address. A proxy must not get the props.
    for name in ("no_proxy", "NO_PROXY"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("http_proxy", refused_url)
    monkeypatch.setenv("HTTP_PROXY", refused_url)
    sidecar.answer_result()
    assert client.render("/", {}, {}).status == 200


def test_healthy_is_true_when_the_sidecar_answers_ok(veneer, sidecar):
    sidecar.reply = (200, "text/plain; charset=utf-8", b"ok")
    assert client.healthy() is True
    assert sidecar.requests[0].method == "GET"
    assert sidecar.requests[0].path == "/health"


def test_healthy_is_false_when_the_sidecar_is_not_available(settings, refused_url):
    settings.VENEER = {"SIDECAR_URL": refused_url}
    assert client.healthy() is False


def test_healthy_is_false_on_a_500(veneer, sidecar):
    sidecar.answer_json(500, {"error": "the render failed"})
    assert client.healthy() is False


ISLAND_HTML = (
    '<div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>'
    '{"post":{"title":"Post 1"}}</script>'
    "<div data-veneer-root><article>Post 1</article></div></div>"
)


def test_island_posts_the_island_request_as_json(veneer, sidecar):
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


def test_island_props_and_headers_are_empty_by_default(veneer, sidecar):
    sidecar.answer_json(200, {"status": 200, "html": ISLAND_HTML})
    client.island("PostCard")
    assert sidecar.requests[0].json() == {"name": "PostCard", "props": {}, "headers": {}}


def test_island_returns_the_markup_of_the_sidecar(veneer, sidecar):
    sidecar.answer_json(200, {"status": 200, "html": ISLAND_HTML})
    assert client.island("PostCard", {"post": {"title": "Post 1"}}) == ISLAND_HTML


def test_island_props_use_the_django_json_encoder(veneer, sidecar):
    sidecar.answer_json(200, {"status": 200, "html": ISLAND_HTML})
    client.island("PostCard", {"price": decimal.Decimal("9.50")})
    assert sidecar.requests[0].json()["props"] == {"price": "9.50"}


def test_island_400_raises_a_render_error(veneer, sidecar):
    sidecar.answer_json(400, {"error": "props must be an object"})
    with pytest.raises(RenderError) as raised:
        client.island("PostCard")
    assert str(raised.value) == "props must be an object"
    assert raised.value.status == 400


def test_island_404_for_an_unknown_island_raises_a_render_error(veneer, sidecar):
    sidecar.answer_json(404, {"error": "no island Nope"})
    with pytest.raises(RenderError) as raised:
        client.island("Nope")
    assert str(raised.value) == "no island Nope"
    assert raised.value.status == 404


def test_island_500_raises_unavailable(veneer, sidecar):
    sidecar.answer_json(500, {"error": "the render failed"})
    with pytest.raises(Unavailable, match="the render failed") as raised:
        client.island("PostCard")
    assert raised.value.status == 500


def test_island_a_refused_connection_raises_unavailable(settings, refused_url):
    settings.VENEER = {"SIDECAR_URL": refused_url}
    with pytest.raises(Unavailable, match="not available"):
        client.island("PostCard")


def test_island_a_timeout_raises_unavailable(settings, sidecar):
    settings.VENEER = {"SIDECAR_URL": sidecar.url, "TIMEOUT": 0.2}
    sidecar.hold = True
    sidecar.answer_json(200, {"status": 200, "html": ISLAND_HTML})
    with pytest.raises(Unavailable, match="time"):
        client.island("PostCard")


def test_island_an_answer_that_stops_before_its_end_raises_unavailable(veneer, sidecar):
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
def test_island_an_answer_that_is_not_an_island_result_raises_unavailable(veneer, sidecar, answer):
    sidecar.answer_json(200, answer)
    with pytest.raises(Unavailable, match="island result"):
        client.island("PostCard")


def test_island_an_answer_that_is_not_json_raises_unavailable(veneer, sidecar):
    sidecar.reply = (200, "text/html", b"<div></div>")
    with pytest.raises(Unavailable, match="island result"):
        client.island("PostCard")


def test_island_an_invalid_name_is_an_error_and_sends_no_request(veneer, sidecar):
    with pytest.raises(ValueError, match="'Post Card'"):
        client.island("Post Card")
    assert sidecar.requests == []


def test_island_props_that_are_not_a_mapping_are_an_error_and_send_no_request(veneer, sidecar):
    with pytest.raises(TypeError):
        client.island("PostCard", [1, 2])
    assert sidecar.requests == []


def test_island_does_not_use_an_http_proxy(veneer, sidecar, refused_url, monkeypatch):
    for name in ("no_proxy", "NO_PROXY"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("http_proxy", refused_url)
    monkeypatch.setenv("HTTP_PROXY", refused_url)
    sidecar.answer_json(200, {"status": 200, "html": ISLAND_HTML})
    assert client.island("PostCard") == ISLAND_HTML


TOKEN = "django-test-token-0123456789abcdef0123"


def test_the_token_of_the_setting_goes_in_the_authorization_header(settings, sidecar):
    settings.VENEER = {"SIDECAR_URL": sidecar.url, "TIMEOUT": 1, "TOKEN": TOKEN}
    sidecar.answer_result()
    client.render("/")
    client.healthy()
    assert [received.headers.get("authorization") for received in sidecar.requests] == [
        f"Bearer {TOKEN}"
    ] * 2


def test_no_token_sends_no_authorization_header(veneer, sidecar):
    sidecar.answer_result()
    client.render("/")
    assert "authorization" not in sidecar.requests[0].headers


def test_a_401_is_a_render_error_that_tells_that_the_token_is_incorrect(settings, sidecar):
    settings.VENEER = {"SIDECAR_URL": sidecar.url, "TIMEOUT": 1, "TOKEN": TOKEN}
    sidecar.answer_json(401, {"error": "unauthorized"})
    with pytest.raises(RenderError) as raised:
        client.island("PostCard")
    assert raised.value.status == 401
    assert str(raised.value) == (
        "the sidecar answered 401: the token of the client is incorrect. "
        "Give the client the token of the sidecar."
    )
