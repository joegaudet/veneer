"""The props-only answer: the shared fixture of @veneer-ts/ssr on `veneer.wsgi.render()` and
`veneer.asgi.render()`.

The fixture is packages/ssr/tests/fixtures/props-answers.json. A request with
`Accept: application/vnd.veneer.props+json` gets the state of the page as JSON, and the sidecar
gets no request. The WSGI and ASGI pages have no CSRF token, so the cases with a token are not for
them. The case with a form state runs with no CSRF token: the request has the `veneer-form`
cookie of the form. The env var VENEER_ROOT sets the root of the monorepo.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

import httpx
import pytest
from test_wsgi import call

import veneer.asgi
import veneer.wsgi
from veneer import Config, wants_props
from veneer.functions.form import form_cookie

TESTS = Path(__file__).resolve().parent
ROOT = Path(os.environ.get("VENEER_ROOT") or TESTS.parents[2])
FIXTURE = json.loads(
    (ROOT / "packages" / "ssr" / "tests" / "fixtures" / "props-answers.json").read_text("utf-8")
)
ACCEPT = FIXTURE["accept"]
ANSWERS = [case for case in FIXTURE["answers"] if "csrf" not in case["state"]]
PROPS_ACCEPT = FIXTURE["mediaType"]
FORM_CASE = next(case for case in FIXTURE["answers"] if "form" in case["state"])
CSRF = ',"csrf":"k9+/Zx==","csrfField":"authenticity_token"'


def test_the_fixture_has_answers_with_no_csrf_token():
    assert len(ANSWERS) == len(FIXTURE["answers"]) - 2
    assert CSRF in FORM_CASE["body"]


def form_cookie_of(case: dict[str, Any]) -> str:
    return form_cookie(case["state"]["form"], secure=False).split(";")[0]


@pytest.mark.parametrize("case", ACCEPT, ids=lambda case: repr(case.get("accept")))
def test_wants_props(case):
    assert wants_props(case.get("accept")) is case["props"]


@pytest.fixture
def config(sidecar):
    return Config(sidecar_url=sidecar.url, timeout=1)


def wsgi_app(config: Config, case: dict[str, Any]) -> Any:
    def app(environ: dict[str, Any], start_response: Any) -> Any:
        return veneer.wsgi.render(
            environ, start_response, case["state"]["props"], status=case["status"], config=config
        )

    return app


def asgi_app(config: Config, case: dict[str, Any]) -> Any:
    async def app(scope: dict[str, Any], receive: Any, send: Any) -> None:
        await veneer.asgi.render(
            scope, send, case["state"]["props"], status=case["status"], config=config
        )

    return app


def environ_of(accept: str | None) -> dict[str, str]:
    return {} if accept is None else {"HTTP_ACCEPT": accept}


@pytest.mark.parametrize("case", ANSWERS, ids=lambda case: case["name"])
def test_wsgi_answers_the_props(config, sidecar, case):
    path, _, query = case["state"]["url"].partition("?")
    answer = call(wsgi_app(config, case), path, query, HTTP_ACCEPT=PROPS_ACCEPT)
    assert answer.status.split(" ")[0] == str(case["status"])
    assert answer.body == case["body"].encode("utf-8")
    for name, value in FIXTURE["headers"].items():
        assert answer.headers[name] == value
    assert answer.headers["content-length"] == str(len(answer.body))
    assert sidecar.requests == []


def test_wsgi_answers_the_props_with_the_form_state(config, sidecar):
    cookie = form_cookie_of(FORM_CASE)
    answer = call(
        wsgi_app(config, FORM_CASE), "/posts/1", HTTP_ACCEPT=PROPS_ACCEPT, HTTP_COOKIE=cookie
    )
    assert answer.status == "200 OK"
    assert answer.body == FORM_CASE["body"].replace(CSRF, "").encode("utf-8")


@pytest.mark.parametrize("case", ACCEPT, ids=lambda case: repr(case.get("accept")))
def test_wsgi_gives_the_page_or_the_props_for_each_accept_header(config, sidecar, case):
    sidecar.answer_result()
    answer = call(wsgi_app(config, ANSWERS[0]), "/posts/1", **environ_of(case.get("accept")))
    if case["props"]:
        assert answer.headers["content-type"] == "application/json"
        assert sidecar.requests == []
    else:
        assert answer.headers["content-type"] == "text/html; charset=utf-8"
        assert answer.headers["vary"] == "Accept"
        assert len(sidecar.requests) == 1


def test_wsgi_adds_accept_to_the_vary_header_of_the_sidecar(config, sidecar):
    sidecar.answer_result(headers={"vary": "Accept-Language"})
    answer = call(wsgi_app(config, ANSWERS[0]), "/posts/1")
    assert answer.headers["vary"] == "Accept-Language, Accept"


def test_wsgi_props_answer_of_a_url_that_is_not_a_path_is_404(config, sidecar):
    answer = call(wsgi_app(config, ANSWERS[0]), "//evil.example/x", HTTP_ACCEPT=PROPS_ACCEPT)
    assert answer.status == "404 Not Found"


async def get(app: Any, url: str, headers: dict[str, str]) -> httpx.Response:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        return await client.get(url, headers=headers)


@pytest.mark.anyio
@pytest.mark.parametrize("case", ANSWERS, ids=lambda case: case["name"])
async def test_asgi_answers_the_props(config, sidecar, case):
    response = await get(asgi_app(config, case), case["state"]["url"], {"accept": PROPS_ACCEPT})
    assert response.status_code == case["status"]
    assert response.content == case["body"].encode("utf-8")
    for name, value in FIXTURE["headers"].items():
        assert response.headers[name] == value
    assert response.headers["content-length"] == str(len(response.content))
    assert sidecar.requests == []


@pytest.mark.anyio
async def test_asgi_answers_the_props_with_the_form_state(config, sidecar):
    headers = {"accept": PROPS_ACCEPT, "cookie": form_cookie_of(FORM_CASE)}
    response = await get(asgi_app(config, FORM_CASE), "/posts/1", headers)
    assert response.status_code == 200
    assert response.content == FORM_CASE["body"].replace(CSRF, "").encode("utf-8")


@pytest.mark.anyio
@pytest.mark.parametrize("case", ACCEPT, ids=lambda case: repr(case.get("accept")))
async def test_asgi_gives_the_page_or_the_props_for_each_accept_header(config, sidecar, case):
    sidecar.answer_result()
    accept = case.get("accept")
    # With no Accept in the case, httpx sends its default `*/*`: also a page.
    headers = {} if accept is None else {"accept": accept}
    response = await get(asgi_app(config, ANSWERS[0]), "/posts/1", headers)
    if case["props"]:
        assert response.headers["content-type"] == "application/json"
        assert sidecar.requests == []
    else:
        assert response.headers["content-type"] == "text/html; charset=utf-8"
        assert response.headers["vary"] == "Accept"
        assert len(sidecar.requests) == 1


@pytest.mark.anyio
async def test_asgi_adds_accept_to_the_vary_header_of_the_sidecar(config, sidecar):
    sidecar.answer_result(headers={"vary": "Accept-Language"})
    response = await get(asgi_app(config, ANSWERS[0]), "/posts/1", {})
    assert response.headers["vary"] == "Accept-Language, Accept"
