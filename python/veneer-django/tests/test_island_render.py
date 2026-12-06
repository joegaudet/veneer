"""`veneer_django.island()` and the `{% veneer_island %}` tag, with the fake sidecar of
conftest.py.
"""

import logging

import pytest
from django.template import Context, engines
from django.utils.safestring import SafeString

import veneer_django
from veneer_django import RenderError, Unavailable

PROPS = {"post": {"title": "From Django", "tags": ["a", "b"]}}

PROPS_SCRIPT = (
    '<script type="application/json" data-veneer-props>'
    '{"post":{"title":"From Django","tags":["a","b"]}}</script>'
)

#: The markup that the sidecar sends.
HTML = (
    f'<div data-veneer-island="PostCard">{PROPS_SCRIPT}'
    "<div data-veneer-root><article><h1>From Django</h1></article></div></div>"
)

#: The markup of the fallback: the same props, and an empty body.
FALLBACK = f'<div data-veneer-island="PostCard">{PROPS_SCRIPT}<div data-veneer-root></div></div>'

TAG_TEMPLATE = '{% load veneer %}<main>{% veneer_island "PostCard" props %}</main>'


@pytest.fixture
def veneer(settings, sidecar):
    settings.VENEER = {"SIDECAR_URL": sidecar.url, "TIMEOUT": 1}
    return settings.VENEER


@pytest.fixture
def no_sidecar(settings, refused_url):
    settings.VENEER = {"SIDECAR_URL": refused_url}
    return settings.VENEER


def render_tag(source, context, request):
    return engines["django"].from_string(source).render(context, request)


def assert_fallback_warning(caplog):
    [record] = caplog.records
    assert record.levelno == logging.WARNING
    assert record.name == "veneer_django"
    assert "The island PostCard renders in the browser" in record.getMessage()


def test_island_gives_the_markup_of_the_sidecar(veneer, sidecar, rf):
    sidecar.answer_json(200, {"status": 200, "html": HTML})
    markup = veneer_django.island(rf.get("/posts/1"), "PostCard", PROPS)
    assert markup == HTML
    assert isinstance(markup, SafeString)


def test_island_sends_the_name_the_props_and_the_forward_headers(veneer, sidecar, rf):
    sidecar.answer_json(200, {"status": 200, "html": HTML})
    request = rf.get(
        "/posts/1",
        HTTP_ACCEPT_LANGUAGE="fr-CA",
        HTTP_COOKIE="sessionid=secret",
        HTTP_AUTHORIZATION="Bearer secret",
    )
    veneer_django.island(request, "PostCard", PROPS)
    [received] = sidecar.requests
    assert received.path == "/island"
    assert received.json() == {
        "name": "PostCard",
        "props": PROPS,
        "headers": {"accept-language": "fr-CA"},
    }


def test_island_sends_the_headers_of_the_setting(settings, sidecar, rf):
    settings.VENEER = {"SIDECAR_URL": sidecar.url, "FORWARD_HEADERS": ["X-Request-Id"]}
    sidecar.answer_json(200, {"status": 200, "html": HTML})
    veneer_django.island(
        rf.get("/", HTTP_ACCEPT_LANGUAGE="fr", HTTP_X_REQUEST_ID="abc"), "PostCard"
    )
    assert sidecar.requests[0].json()["headers"] == {"x-request-id": "abc"}


def test_island_no_props_sends_an_empty_object(veneer, sidecar, rf):
    sidecar.answer_json(200, {"status": 200, "html": HTML})
    veneer_django.island(rf.get("/"), "PostCard")
    assert sidecar.requests[0].json()["props"] == {}


def test_island_400_raises_a_render_error(veneer, sidecar, rf):
    sidecar.answer_json(400, {"error": "props must be an object"})
    with pytest.raises(RenderError, match="props must be an object"):
        veneer_django.island(rf.get("/"), "PostCard", PROPS)


def test_island_an_unknown_island_raises_a_render_error(veneer, sidecar, rf):
    sidecar.answer_json(404, {"error": "no island Nope"})
    with pytest.raises(RenderError, match="no island Nope") as raised:
        veneer_django.island(rf.get("/"), "Nope")
    assert raised.value.status == 404


def test_island_fallback_on_a_500(veneer, sidecar, rf, caplog):
    sidecar.answer_json(500, {"error": "the render failed"})
    with caplog.at_level(logging.WARNING, logger="veneer_django"):
        markup = veneer_django.island(rf.get("/"), "PostCard", PROPS)
    assert markup == FALLBACK
    assert isinstance(markup, SafeString)
    assert_fallback_warning(caplog)


def test_island_fallback_when_the_connection_is_refused(no_sidecar, rf, caplog):
    with caplog.at_level(logging.WARNING, logger="veneer_django"):
        markup = veneer_django.island(rf.get("/"), "PostCard", PROPS)
    assert markup == FALLBACK
    assert_fallback_warning(caplog)


def test_island_fallback_on_a_timeout(settings, sidecar, rf, caplog):
    settings.VENEER = {"SIDECAR_URL": sidecar.url, "TIMEOUT": 0.2}
    sidecar.hold = True
    sidecar.answer_json(200, {"status": 200, "html": HTML})
    with caplog.at_level(logging.WARNING, logger="veneer_django"):
        markup = veneer_django.island(rf.get("/"), "PostCard", PROPS)
    assert markup == FALLBACK
    assert_fallback_warning(caplog)


def test_island_without_fallback_unavailable_goes_up(settings, refused_url, rf):
    settings.VENEER = {"SIDECAR_URL": refused_url, "FALLBACK": False}
    with pytest.raises(Unavailable):
        veneer_django.island(rf.get("/"), "PostCard", PROPS)


def test_island_an_invalid_name_is_an_error_and_sends_no_request(veneer, sidecar, rf):
    with pytest.raises(ValueError, match="'Post Card'"):
        veneer_django.island(rf.get("/"), "Post Card")
    assert sidecar.requests == []


def test_island_an_invalid_name_is_an_error_also_with_no_sidecar(no_sidecar, rf):
    with pytest.raises(ValueError):
        veneer_django.island(rf.get("/"), "Post Card")


def test_island_props_that_are_not_a_mapping_are_an_error(veneer, sidecar, rf):
    with pytest.raises(TypeError):
        veneer_django.island(rf.get("/"), "PostCard", ["post"])
    assert sidecar.requests == []


def test_the_tag_writes_the_markup_of_the_sidecar(veneer, sidecar, rf):
    sidecar.answer_json(200, {"status": 200, "html": HTML})
    request = rf.get("/posts/1", HTTP_ACCEPT_LANGUAGE="fr-CA")
    html = render_tag(TAG_TEMPLATE, {"props": PROPS}, request)
    assert html == f"<main>{HTML}</main>"
    assert sidecar.requests[0].json() == {
        "name": "PostCard",
        "props": PROPS,
        "headers": {"accept-language": "fr-CA"},
    }


def test_the_tag_with_no_props(veneer, sidecar, rf):
    sidecar.answer_json(200, {"status": 200, "html": HTML})
    render_tag('{% load veneer %}{% veneer_island "PostCard" %}', {}, rf.get("/"))
    assert sidecar.requests[0].json()["props"] == {}


def test_the_tag_takes_the_name_from_a_variable(veneer, sidecar, rf):
    sidecar.answer_json(200, {"status": 200, "html": HTML})
    render_tag("{% load veneer %}{% veneer_island name %}", {"name": "PostCard"}, rf.get("/"))
    assert sidecar.requests[0].json()["name"] == "PostCard"


def test_the_tag_fallback(no_sidecar, rf, caplog):
    with caplog.at_level(logging.WARNING, logger="veneer_django"):
        html = render_tag(TAG_TEMPLATE, {"props": PROPS}, rf.get("/"))
    assert html == f"<main>{FALLBACK}</main>"
    assert_fallback_warning(caplog)


def test_the_tag_raises_a_render_error(veneer, sidecar, rf):
    sidecar.answer_json(404, {"error": "no island PostCard"})
    with pytest.raises(RenderError, match="no island PostCard"):
        render_tag(TAG_TEMPLATE, {"props": PROPS}, rf.get("/"))


def test_the_tag_reads_the_request_variable_of_a_plain_context(veneer, sidecar, rf):
    sidecar.answer_json(200, {"status": 200, "html": HTML})
    request = rf.get("/", HTTP_ACCEPT_LANGUAGE="fr-CA")
    template = engines["django"].from_string(TAG_TEMPLATE).template
    html = template.render(Context({"props": PROPS, "request": request}))
    assert html == f"<main>{HTML}</main>"
    assert sidecar.requests[0].json()["headers"] == {"accept-language": "fr-CA"}


def test_the_tag_with_no_request_is_an_error(veneer, sidecar):
    with pytest.raises(ValueError, match="needs the request"):
        render_tag(TAG_TEMPLATE, {"props": PROPS}, None)
    assert sidecar.requests == []
