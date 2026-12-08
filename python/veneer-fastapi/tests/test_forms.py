"""The form post of a server form on FastAPI: the shared fixture of @veneer-ts/ssr through the
TestClient, and the form state in a page render.

The fixture is packages/ssr/tests/fixtures/form-calls.json. FastAPI checks the Origin, so it runs
the cases of the kind "all" or "origin": `{csrfField}` goes out of the body. The env var
VENEER_ROOT sets the root of the monorepo.
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any
from urllib.parse import quote

import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient
from test_functions import app as functions_app
from veneer.functions.form import FORM_COOKIE_DELETE, FORM_COOKIE_DELETE_HTTPS

import veneer_fastapi
from veneer_fastapi import Config

TESTS = Path(__file__).resolve().parent
ROOT = Path(os.environ.get("VENEER_ROOT") or TESTS.parents[2])
FIXTURE = json.loads(
    (ROOT / "packages" / "ssr" / "tests" / "fixtures" / "form-calls.json").read_text("utf-8")
)
CASES = [case for case in FIXTURE["cases"] if case["hosts"] in ("all", "origin")]
#: A token for the `{csrf}` placeholders. A host that checks the Origin does not read it.
TOKEN = "k9+/Zx=="


def test_the_fixture_has_cases_of_each_kind():
    assert {case["hosts"] for case in CASES} == {"all", "origin"}


def body_of(request: dict[str, Any]) -> bytes:
    text = request["body"].replace("{csrfField}", "").replace("{csrf}", quote(TOKEN, safe=""))
    return text.encode("utf-8").ljust(request.get("padTo", 0), b" ")


def post(request: dict[str, Any], base_url: str = "http://app.test", **headers: str) -> Any:
    sent = {k: TOKEN if v == "{csrf}" else v for k, v in request["headers"].items()}
    with TestClient(functions_app, base_url=base_url) as client:
        return client.request(
            request["method"],
            request["path"],
            content=body_of(request),
            headers={**sent, **headers},
            follow_redirects=False,
        )


@pytest.mark.parametrize("case", CASES, ids=lambda case: case["name"])
def test_each_case(case):
    request = case["request"]
    response = post(request, "https://app.test" if request.get("secure") else "http://app.test")
    expected = case["response"]
    assert response.status_code == expected["status"]
    assert response.content == expected["body"].encode("utf-8")
    for name, value in expected["headers"].items():
        assert response.headers[name] == value
    if "set-cookie" not in expected["headers"]:
        assert "set-cookie" not in response.headers


# ---------- the form state in a page render ----------

COOKIE = FIXTURE["pageCookie"][0]["cookie"]
FORM = FIXTURE["pageCookie"][0]["form"]
STATE = re.compile(r'id="veneer-state">(.*?)</script>')


def page_app(config: Config) -> FastAPI:
    app = FastAPI()
    app.state.veneer = config

    @app.get("/{path:path}")
    async def page(request: Request) -> Any:
        return await veneer_fastapi.render(request, {"a": 1})

    return app


def get(app: FastAPI, headers: dict[str, str]) -> Any:
    with TestClient(app) as client:
        return client.get("/posts/1", headers=headers)


def test_a_page_sends_the_form_to_the_sidecar_puts_it_in_the_state_and_deletes_the_cookie(
    sidecar,
):
    sidecar.answer_result()
    response = get(page_app(Config(sidecar_url=sidecar.url, timeout=1)), {"cookie": COOKIE})
    assert sidecar.requests[0].json()["form"] == FORM
    state = json.loads(STATE.search(response.text).group(1))
    assert list(state) == ["url", "props", "form"]
    assert state["form"] == FORM
    assert response.headers["set-cookie"] == FORM_COOKIE_DELETE


def test_a_page_with_no_cookie_sends_no_form_and_deletes_nothing(sidecar):
    sidecar.answer_result()
    response = get(page_app(Config(sidecar_url=sidecar.url, timeout=1)), {})
    assert "form" not in sidecar.requests[0].json()
    assert "set-cookie" not in response.headers


def test_the_props_answer_has_the_form_and_deletes_the_cookie(sidecar):
    headers = {"cookie": COOKIE, "accept": "application/vnd.veneer.props+json"}
    response = get(page_app(Config(sidecar_url=sidecar.url, timeout=1)), headers)
    assert response.json() == {"url": "/posts/1", "props": {"a": 1}, "form": FORM}
    assert response.headers["set-cookie"] == FORM_COOKIE_DELETE
    assert sidecar.requests == []


@pytest.mark.parametrize(
    ("cookie", "base_url", "form", "delete"),
    [
        (f"__Host-{COOKIE}", "https://app.test", FORM, FORM_COOKIE_DELETE_HTTPS),
        (COOKIE, "https://app.test", None, None),
        (f"__Host-{COOKIE}", "http://app.test", None, None),
    ],
)
def test_a_page_reads_and_deletes_only_the_cookie_of_its_scheme(
    sidecar, cookie, base_url, form, delete
):
    app = page_app(Config(sidecar_url=sidecar.url, timeout=1))
    headers = {"cookie": cookie, "accept": "application/vnd.veneer.props+json"}
    with TestClient(app, base_url=base_url) as client:
        response = client.get("/posts/1", headers=headers)
    assert response.json().get("form") == form
    assert response.headers.get("set-cookie") == delete
