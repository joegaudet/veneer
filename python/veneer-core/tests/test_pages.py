"""`render_page()`, `render_island()` and their async forms, with the fake sidecar of conftest.py.

Each test of the two functions runs with the sync client and with the async client.
"""

import datetime
import functools
import json
import logging
import types

import anyio
import pytest

from veneer import (
    Client,
    Page,
    RenderError,
    Unavailable,
    UnsafeRedirect,
    island_markup,
    render_island,
    render_island_async,
    render_page,
    render_page_async,
)
from veneer.aio import AsyncClient

PROPS = {"post": {"title": "Hello", "tags": ["a", "b"]}}
ISLAND_HTML = (
    '<div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>'
    '{"post":{"title":"Hello","tags":["a","b"]}}</script>'
    "<div data-veneer-root><article>Hello</article></div></div>"
)


def blocking(function):
    """Runs an async function in `anyio.run`, with keyword arguments."""
    return lambda *args, **kwargs: anyio.run(functools.partial(function, *args, **kwargs))


@pytest.fixture(params=["sync", "async"])
def api(request):
    if request.param == "sync":
        return types.SimpleNamespace(
            client=Client, render_page=render_page, render_island=render_island
        )
    return types.SimpleNamespace(
        client=AsyncClient,
        render_page=blocking(render_page_async),
        render_island=blocking(render_island_async),
    )


@pytest.fixture
def client(api, sidecar):
    return api.client(sidecar.url, timeout=1)


@pytest.fixture
def down(api, refused_url):
    """A client of a sidecar that refuses each connection."""
    return api.client(refused_url)


def assert_warning(caplog, logger, text):
    [record] = caplog.records
    assert record.levelno == logging.WARNING
    assert record.name == logger
    assert text in record.getMessage()


def test_a_result_gives_a_page(api, client, sidecar):
    result = sidecar.answer_result(headers={"cache-control": "no-store"})
    page = api.render_page(client, "/posts/1", PROPS)
    assert page == Page(
        status=200,
        head=result["head"],
        body=result["body"],
        state=result["state"],
        headers={"cache-control": "no-store"},
        location=None,
    )


def test_the_request_has_the_url_the_headers_and_the_props(api, client, sidecar):
    sidecar.answer_result()
    api.render_page(client, "/posts/1?tab=a", PROPS, headers={"accept-language": "fr"})
    assert sidecar.requests[0].json() == {
        "url": "/posts/1?tab=a",
        "headers": {"accept-language": "fr"},
        "props": PROPS,
    }


def test_no_props_sends_an_empty_object(api, client, sidecar):
    sidecar.answer_result()
    api.render_page(client, "/")
    assert sidecar.requests[0].json()["props"] == {}


def test_props_that_are_not_a_mapping_are_an_error_and_send_no_request(api, client, sidecar):
    with pytest.raises(TypeError, match="props must be a mapping"):
        api.render_page(client, "/", ["post"])
    assert sidecar.requests == []


def test_a_404_of_the_app_gives_a_page_with_status_404(api, client, sidecar):
    sidecar.answer_result(status=404, head="", body="<main>Not found</main>")
    page = api.render_page(client, "/nothing")
    assert page.status == 404
    assert page.body == "<main>Not found</main>"


def test_a_redirect_gives_the_location_and_the_other_headers(api, client, sidecar):
    sidecar.answer_result(
        status=302,
        head="",
        body="",
        headers={"location": "/posts/2", "cache-control": "no-store"},
        state={"url": "/posts/2", "props": {}},
    )
    page = api.render_page(client, "/posts/old")
    assert page.status == 302
    assert page.location == "/posts/2"
    assert page.headers == {"cache-control": "no-store"}


@pytest.mark.parametrize(
    "location",
    ["//evil.example/x", "https://evil.example/", "/\\evil.example", "evil.example", "/a b", ""],
)
def test_a_redirect_to_a_location_that_is_not_a_path_is_refused(api, client, sidecar, location):
    sidecar.answer_result(status=302, head="", body="", headers={"location": location})
    with pytest.raises(UnsafeRedirect, match="not a path"):
        api.render_page(client, "/posts/old")


def test_a_redirect_with_no_location_is_refused(api, client, sidecar):
    sidecar.answer_result(status=302, head="", body="", headers={})
    with pytest.raises(UnsafeRedirect):
        api.render_page(client, "/posts/old")


def test_a_render_error_is_not_a_fallback(api, client, sidecar):
    sidecar.answer_json(400, {"error": "props must be an object"})
    with pytest.raises(RenderError, match="props must be an object"):
        api.render_page(client, "/")


def test_fallback_gives_an_empty_page_with_the_state(api, down, caplog):
    props = types.MappingProxyType(PROPS)
    with caplog.at_level(logging.WARNING, logger="veneer"):
        page = api.render_page(down, "/posts/1?tab=a", props)
    assert page == Page(
        status=200, head="", body="", state={"url": "/posts/1?tab=a", "props": PROPS}
    )
    assert type(page.state["props"]) is dict
    assert_warning(caplog, "veneer", "The page renders in the browser")


def test_fallback_on_a_500(api, client, sidecar, caplog):
    sidecar.answer_json(500, {"error": "the render failed"})
    with caplog.at_level(logging.WARNING, logger="veneer"):
        page = api.render_page(client, "/", PROPS)
    assert (page.status, page.body, page.state) == (200, "", {"url": "/", "props": PROPS})
    assert_warning(caplog, "veneer", "the render failed")


def test_fallback_logs_on_the_logger_of_the_argument(api, down, caplog):
    with caplog.at_level(logging.WARNING, logger="host"):
        api.render_page(down, "/", logger=logging.getLogger("host"))
    assert_warning(caplog, "host", "The page renders in the browser")


def test_without_fallback_unavailable_goes_up(api, down):
    with pytest.raises(Unavailable):
        api.render_page(down, "/", fallback=False)


def test_island_gives_the_markup_of_the_sidecar(api, client, sidecar):
    sidecar.answer_json(200, {"status": 200, "html": ISLAND_HTML})
    assert api.render_island(client, "PostCard", PROPS) == ISLAND_HTML


def test_island_sends_the_name_the_props_and_the_headers(api, client, sidecar):
    sidecar.answer_json(200, {"status": 200, "html": ISLAND_HTML})
    api.render_island(client, "PostCard", PROPS, headers={"accept-language": "fr"})
    assert sidecar.requests[0].json() == {
        "name": "PostCard",
        "props": PROPS,
        "headers": {"accept-language": "fr"},
    }


def test_island_fallback_gives_the_markup_with_an_empty_body(api, down, caplog):
    with caplog.at_level(logging.WARNING, logger="veneer"):
        markup = api.render_island(down, "PostCard", PROPS)
    assert markup == island_markup("PostCard", PROPS, "")
    assert_warning(caplog, "veneer", "The island PostCard renders in the browser")


def test_island_fallback_on_a_500(api, client, sidecar):
    sidecar.answer_json(500, {"error": "the render failed"})
    assert api.render_island(client, "PostCard") == island_markup("PostCard", {}, "")


def test_island_without_fallback_unavailable_goes_up(api, down):
    with pytest.raises(Unavailable):
        api.render_island(down, "PostCard", PROPS, fallback=False)


def test_island_an_unknown_island_is_a_render_error(api, client, sidecar):
    sidecar.answer_json(404, {"error": "no island Nope"})
    with pytest.raises(RenderError, match="no island Nope"):
        api.render_island(client, "Nope")


def test_island_an_invalid_name_is_an_error_before_a_request(api, down):
    with pytest.raises(ValueError, match="'Post Card'"):
        api.render_island(down, "Post Card")


def test_island_props_that_are_not_a_mapping_are_an_error_before_a_request(api, down):
    with pytest.raises(TypeError):
        api.render_island(down, "PostCard", ["post"])


class DateEncoder(json.JSONEncoder):
    def default(self, o):
        if isinstance(o, datetime.date):
            return o.isoformat()
        return super().default(o)


def test_island_fallback_uses_the_encoder_of_the_client(api, refused_url):
    client = api.client(refused_url, encoder=DateEncoder)
    markup = api.render_island(client, "Card", {"at": datetime.date(2026, 12, 5)})
    assert markup == island_markup("Card", {"at": "2026-12-05"}, "")
