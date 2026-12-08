"""The props-only answer: the shared fixture of @veneer-ts/ssr on `veneer_fastapi.render()`, with
the TestClient of FastAPI.

The fixture is packages/ssr/tests/fixtures/props-answers.json. A request with
`Accept: application/vnd.veneer.props+json` gets the state of the page as JSON, and the sidecar
gets no request. A FastAPI page has no CSRF token, so the cases with a token are not for it. The
case with a form state runs with no CSRF token: the request has the `veneer-form` cookie of the
form. The env var VENEER_ROOT sets the root of the monorepo.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient
from veneer.functions.form import form_cookie

import veneer_fastapi
from veneer_fastapi import Config

TESTS = Path(__file__).resolve().parent
ROOT = Path(os.environ.get("VENEER_ROOT") or TESTS.parents[2])
FIXTURE = json.loads(
    (ROOT / "packages" / "ssr" / "tests" / "fixtures" / "props-answers.json").read_text("utf-8")
)
ANSWERS = [case for case in FIXTURE["answers"] if "csrf" not in case["state"]]
PROPS_ACCEPT = FIXTURE["mediaType"]
FORM_CASE = next(case for case in FIXTURE["answers"] if "form" in case["state"])
CSRF = ',"csrf":"k9+/Zx==","csrfField":"authenticity_token"'


def make_app(config: Config, case: dict[str, Any]) -> FastAPI:
    app = FastAPI()
    app.state.veneer = config

    @app.get("/{path:path}")
    async def page(request: Request) -> Any:
        return await veneer_fastapi.render(request, case["state"]["props"], status=case["status"])

    return app


def get(app: FastAPI, url: str, headers: dict[str, str]) -> Any:
    with TestClient(app) as client:
        return client.get(url, headers=headers, follow_redirects=False)


@pytest.fixture
def config(sidecar):
    return Config(sidecar_url=sidecar.url, timeout=1)


def test_the_fixture_has_answers_with_no_csrf_token():
    assert len(ANSWERS) == len(FIXTURE["answers"]) - 2
    assert CSRF in FORM_CASE["body"]


@pytest.mark.parametrize("case", ANSWERS, ids=lambda case: case["name"])
def test_render_answers_the_props(config, sidecar, case):
    response = get(make_app(config, case), case["state"]["url"], {"accept": PROPS_ACCEPT})
    assert response.status_code == case["status"]
    assert response.content == case["body"].encode("utf-8")
    for name, value in FIXTURE["headers"].items():
        assert response.headers[name] == value
    assert sidecar.requests == []


def test_render_answers_the_props_with_the_form_state(config, sidecar):
    cookie = form_cookie(FORM_CASE["state"]["form"], secure=False).split(";")[0]
    headers = {"accept": PROPS_ACCEPT, "cookie": cookie}
    response = get(make_app(config, FORM_CASE), FORM_CASE["state"]["url"], headers)
    assert response.status_code == 200
    assert response.content == FORM_CASE["body"].replace(CSRF, "").encode("utf-8")


@pytest.mark.parametrize("accept", FIXTURE["accept"], ids=lambda case: repr(case.get("accept")))
def test_render_gives_the_page_or_the_props_for_each_accept_header(config, sidecar, accept):
    sidecar.answer_result()
    # With no Accept in the case, the TestClient sends its default `*/*`: also a page.
    headers = {} if "accept" not in accept else {"accept": accept["accept"]}
    response = get(make_app(config, ANSWERS[0]), "/posts/1", headers)
    if accept["props"]:
        assert response.headers["content-type"] == "application/json"
        assert sidecar.requests == []
    else:
        assert response.headers["content-type"] == "text/html; charset=utf-8"
        assert response.headers["vary"] == "Accept"
        assert len(sidecar.requests) == 1


def test_render_adds_accept_to_the_vary_header_of_the_sidecar(config, sidecar):
    sidecar.answer_result(headers={"vary": "Accept-Language"})
    response = get(make_app(config, ANSWERS[0]), "/posts/1", {})
    assert response.headers["vary"] == "Accept-Language, Accept"
