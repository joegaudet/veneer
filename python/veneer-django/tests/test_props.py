"""The props-only answer: the shared fixture of @veneer-ts/ssr on `veneer_django.render()`, with
the test client of Django and a URL conf.

The fixture is packages/ssr/tests/fixtures/props-answers.json. A request with
`Accept: application/vnd.veneer.props+json` gets the state of the page as JSON, and the sidecar
gets no request. The state of a Django page always has the CSRF token (the `csrf_token` fixture
gives the token of the fixture) and the CSRF field of Django, `csrfmiddlewaretoken`, so a case
with no token expects them after the props, as in the cases with a token. The fixture has the
field of Rails, `authenticity_token`: the test changes it to the field of Django. The case with a
form state sends the `veneer-form` cookie of the form. The env var VENEER_ROOT sets the root of
the monorepo.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

import pytest
from django.test import Client
from django.urls import path
from veneer.functions.form import form_cookie

import veneer_django

TESTS = Path(__file__).resolve().parent
ROOT = Path(os.environ.get("VENEER_ROOT") or TESTS.parents[2])
FIXTURE = json.loads(
    (ROOT / "packages" / "ssr" / "tests" / "fixtures" / "props-answers.json").read_text("utf-8")
)
PROPS_ACCEPT = FIXTURE["mediaType"]
TOKEN = "k9+/Zx=="

#: The case of the view: the props and the status that the view gives to `render()`.
CASE: dict[str, Any] = FIXTURE["answers"][0]


def page(request: Any, rest: str) -> Any:
    return veneer_django.render(request, CASE["state"]["props"], status=CASE["status"])


urlpatterns = [path("<path:rest>", page)]


def expected_body(case: dict[str, Any]) -> bytes:
    body = case["body"]
    if "csrf" not in case["state"]:
        body = body[:-1] + f',"csrf":{json.dumps(TOKEN)},"csrfField":"authenticity_token"}}'
    field = '"csrfField":"authenticity_token"'
    return body.replace(field, '"csrfField":"csrfmiddlewaretoken"').encode("utf-8")


@pytest.fixture
def client(settings, sidecar, csrf_token):
    assert csrf_token == TOKEN
    settings.ROOT_URLCONF = __name__
    settings.VENEER = {"SIDECAR_URL": sidecar.url, "TIMEOUT": 1}
    return Client()


@pytest.fixture
def case(request, monkeypatch):
    monkeypatch.setattr(f"{__name__}.CASE", request.param)
    return request.param


def test_the_fixture_has_cases_with_the_csrf_token_of_the_conftest():
    assert [case["state"].get("csrf") for case in FIXTURE["answers"]].count(TOKEN) == 2


@pytest.mark.parametrize("case", FIXTURE["answers"], ids=lambda case: case["name"], indirect=True)
def test_render_answers_the_props(client, sidecar, case):
    if "form" in case["state"]:
        cookie = form_cookie(case["state"]["form"], secure=False).split(";")[0]
        client.cookies["veneer-form"] = cookie.partition("=")[2]
    response = client.get(case["state"]["url"], headers={"accept": PROPS_ACCEPT})
    assert response.status_code == case["status"]
    assert response.content == expected_body(case)
    for name, value in FIXTURE["headers"].items():
        assert response[name] == value
    assert sidecar.requests == []


@pytest.mark.parametrize("accept", FIXTURE["accept"], ids=lambda case: repr(case.get("accept")))
def test_render_gives_the_page_or_the_props_for_each_accept_header(client, sidecar, accept):
    sidecar.answer_result()
    headers = {} if "accept" not in accept else {"accept": accept["accept"]}
    response = client.get("/posts/1", headers=headers)
    if accept["props"]:
        assert response["Content-Type"] == "application/json"
        assert sidecar.requests == []
    else:
        assert response["Content-Type"] == "text/html; charset=utf-8"
        assert response["Vary"] == "Accept"
        assert len(sidecar.requests) == 1


def test_render_adds_accept_to_the_vary_header_of_the_sidecar(client, sidecar):
    sidecar.answer_result(headers={"vary": "Accept-Language"})
    assert client.get("/posts/1")["Vary"] == "Accept-Language, Accept"
