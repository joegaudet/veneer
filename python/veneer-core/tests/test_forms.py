"""The form post of a server form: the shared fixture of @veneer-ts/ssr on
`veneer.wsgi.functions()` and `veneer.asgi.functions()`, the `veneer-form` cookie, and the form
state in a page render.

The fixture is packages/ssr/tests/fixtures/form-calls.json. WSGI and ASGI check the Origin, so
they run the cases of the kind "all" or "origin": `{csrfField}` goes out of the body. The env var
VENEER_ROOT sets the root of the monorepo.
"""

from __future__ import annotations

import io
import json
import os
import re
from pathlib import Path
from typing import Any
from urllib.parse import quote
from wsgiref.util import setup_testing_defaults
from wsgiref.validate import validator

import httpx
import pytest
from fixture_functions import functions
from test_wsgi import call

import veneer.asgi
import veneer.wsgi
from veneer import Config
from veneer.functions.form import FORM_COOKIE_DELETE, form_cookie, read_form_cookie

TESTS = Path(__file__).resolve().parent
ROOT = Path(os.environ.get("VENEER_ROOT") or TESTS.parents[2])
FIXTURE = json.loads(
    (ROOT / "packages" / "ssr" / "tests" / "fixtures" / "form-calls.json").read_text("utf-8")
)
CASES = [case for case in FIXTURE["cases"] if case["hosts"] in ("all", "origin")]
#: A token for the `{csrf}` placeholders. A host that checks the Origin does not read it.
TOKEN = "k9+/Zx=="
FORM = {
    "name": "create-comment",
    "error": {"kind": "invalid", "fields": {"post-id": ["must be an integer"]}},
    "values": {"post-id": "1x", "body": "é/</script>"},
}


def test_the_fixture_has_cases_of_each_kind():
    assert len(CASES) == len(FIXTURE["cases"]) - 4
    assert {case["hosts"] for case in CASES} == {"all", "origin"}
    assert FIXTURE["deleteCookie"] == FORM_COOKIE_DELETE


def body_of(request: dict[str, Any]) -> bytes:
    text = request["body"].replace("{csrfField}", "").replace("{csrf}", quote(TOKEN, safe=""))
    return text.encode("utf-8").ljust(request.get("padTo", 0), b" ")


def headers_of(request: dict[str, Any]) -> dict[str, str]:
    return {k: TOKEN if v == "{csrf}" else v for k, v in request["headers"].items()}


def assert_answer(case: dict[str, Any], status: int, headers: Any, body: bytes) -> None:
    expected = case["response"]
    assert status == expected["status"]
    assert body == expected["body"].encode("utf-8")
    for name, value in expected["headers"].items():
        assert headers[name] == value
    if "set-cookie" not in expected["headers"]:
        assert "set-cookie" not in headers


def not_found(environ: Any, start_response: Any) -> list[bytes]:
    start_response("404 Not Found", [("content-type", "text/plain")])
    return [b"the app"]


def wsgi_post(app: Any, request: dict[str, Any], **environ: Any) -> tuple[int, dict, bytes]:
    values: dict[str, Any] = {}
    setup_testing_defaults(values)
    body = body_of(request)
    values.update(
        REQUEST_METHOD=request["method"],
        PATH_INFO=request["path"],
        QUERY_STRING="",
        CONTENT_LENGTH=str(len(body)),
        **{"wsgi.input": io.BytesIO(body)},
    )
    values.pop("HTTP_HOST", None)
    for name, value in headers_of(request).items():
        key = name.upper().replace("-", "_")
        values[key if key == "CONTENT_TYPE" else f"HTTP_{key}"] = value
    values.update(environ)
    started: dict[str, Any] = {}

    def start_response(status: str, headers: list[tuple[str, str]], exc_info: Any = None) -> Any:
        started.update(status=int(status.split()[0]), headers=dict(headers))

    chunks = validator(app)(values, start_response)
    answer = b"".join(chunks)
    chunks.close()
    return started["status"], started["headers"], answer


@pytest.mark.parametrize("case", CASES, ids=lambda case: case["name"])
def test_each_case_on_wsgi(case):
    app = veneer.wsgi.functions(functions, not_found)
    assert_answer(case, *wsgi_post(app, case["request"]))


@pytest.mark.anyio
@pytest.mark.parametrize("case", CASES, ids=lambda case: case["name"])
async def test_each_case_on_asgi(case):
    request = case["request"]
    transport = httpx.ASGITransport(app=veneer.asgi.functions(functions, not_found))
    async with httpx.AsyncClient(transport=transport, base_url="http://app.test") as client:
        response = await client.request(
            request["method"],
            request["path"],
            content=body_of(request),
            headers=headers_of(request),
        )
    assert_answer(case, response.status_code, response.headers, response.content)


FAILED_FORM = next(case for case in CASES if case["request"]["path"].endswith("/fail"))


def test_the_cookie_has_secure_on_https_on_wsgi():
    app = veneer.wsgi.functions(functions, not_found)
    request = {**FAILED_FORM["request"], "headers": {**FAILED_FORM["request"]["headers"]}}
    request["headers"]["origin"] = "https://app.test"
    _, headers, _ = wsgi_post(app, request, **{"wsgi.url_scheme": "https"})
    assert headers["set-cookie"] == FAILED_FORM["response"]["headers"]["set-cookie"] + "; Secure"


@pytest.mark.anyio
async def test_the_cookie_has_secure_on_https_on_asgi():
    request = FAILED_FORM["request"]
    transport = httpx.ASGITransport(app=veneer.asgi.functions(functions, not_found))
    async with httpx.AsyncClient(transport=transport, base_url="https://app.test") as client:
        response = await client.post(
            request["path"],
            content=body_of(request),
            headers={**request["headers"], "origin": "https://app.test"},
        )
    assert response.headers["set-cookie"].endswith("; HttpOnly; Secure")


# ---------- the cookie ----------


@pytest.mark.parametrize("case", FIXTURE["pageCookie"], ids=lambda case: case["name"])
def test_each_page_cookie(case):
    assert read_form_cookie(case["cookie"]) == case["form"]


def test_the_cookie_writer_and_the_reader_agree():
    cookie = form_cookie(FORM, secure=False)
    assert read_form_cookie(cookie.split(";")[0]) == FORM


# ---------- the form state in a page render ----------

COOKIE = FIXTURE["pageCookie"][0]["cookie"]
STATE = re.compile(r'id="veneer-state">(.*?)</script>')


@pytest.fixture
def config(sidecar):
    return Config(sidecar_url=sidecar.url, timeout=1)


def wsgi_page(config: Config) -> Any:
    def app(environ: dict[str, Any], start_response: Any) -> Any:
        return veneer.wsgi.render(environ, start_response, {"a": 1}, config=config)

    return app


def asgi_page(config: Config) -> Any:
    async def app(scope: dict[str, Any], receive: Any, send: Any) -> None:
        await veneer.asgi.render(scope, send, {"a": 1}, config=config)

    return app


def state_of(html: str) -> Any:
    return json.loads(STATE.search(html).group(1))


def test_wsgi_sends_the_form_to_the_sidecar_puts_it_in_the_state_and_deletes_the_cookie(
    config, sidecar
):
    sidecar.answer_result()
    answer = call(wsgi_page(config), "/posts/1", HTTP_COOKIE=COOKIE)
    assert sidecar.requests[0].json()["form"] == FORM
    assert "csrf" not in sidecar.requests[0].json()
    assert list(state_of(answer.html)) == ["url", "props", "form"]
    assert state_of(answer.html)["form"] == FORM
    assert ("set-cookie", FORM_COOKIE_DELETE) in answer.raw


def test_wsgi_sends_no_form_and_deletes_nothing_with_no_cookie(config, sidecar):
    sidecar.answer_result()
    answer = call(wsgi_page(config), "/posts/1", HTTP_COOKIE="theme=dark")
    assert list(sidecar.requests[0].json()) == ["url", "headers", "props"]
    assert list(state_of(answer.html)) == ["url", "props"]
    assert "set-cookie" not in answer.headers


def test_wsgi_deletes_a_bad_cookie_and_sends_no_form(config, sidecar):
    sidecar.answer_result()
    answer = call(wsgi_page(config), "/posts/1", HTTP_COOKIE="veneer-form=bm90IGpzb24")
    assert "form" not in sidecar.requests[0].json()
    assert answer.headers["set-cookie"] == FORM_COOKIE_DELETE


def test_wsgi_fallback_page_has_the_form(refused_url):
    answer = call(wsgi_page(Config(sidecar_url=refused_url)), "/posts/1", HTTP_COOKIE=COOKIE)
    assert state_of(answer.html)["form"] == FORM


def test_wsgi_props_answer_has_the_form_and_deletes_the_cookie(config, sidecar):
    accept = "application/vnd.veneer.props+json"
    answer = call(wsgi_page(config), "/posts/1", HTTP_COOKIE=COOKIE, HTTP_ACCEPT=accept)
    assert json.loads(answer.body) == {"url": "/posts/1", "props": {"a": 1}, "form": FORM}
    assert answer.headers["set-cookie"] == FORM_COOKIE_DELETE


@pytest.mark.anyio
async def test_asgi_sends_the_form_to_the_sidecar_puts_it_in_the_state_and_deletes_the_cookie(
    config, sidecar
):
    sidecar.answer_result()
    transport = httpx.ASGITransport(app=asgi_page(config))
    async with httpx.AsyncClient(transport=transport, base_url="http://app.test") as client:
        response = await client.get("/posts/1", headers={"cookie": COOKIE})
    assert sidecar.requests[0].json()["form"] == FORM
    assert list(state_of(response.text)) == ["url", "props", "form"]
    assert response.headers["set-cookie"] == FORM_COOKIE_DELETE


@pytest.mark.anyio
async def test_asgi_props_answer_has_the_form_and_deletes_the_cookie(config, sidecar):
    transport = httpx.ASGITransport(app=asgi_page(config))
    headers = {"cookie": COOKIE, "accept": "application/vnd.veneer.props+json"}
    async with httpx.AsyncClient(transport=transport, base_url="http://app.test") as client:
        response = await client.get("/posts/1", headers=headers)
    assert response.json() == {"url": "/posts/1", "props": {"a": 1}, "form": FORM}
    assert response.headers["set-cookie"] == FORM_COOKIE_DELETE


def test_asgi_reads_the_cookie_of_each_cookie_header():
    # HTTP/2 can split the cookies into more than one header.
    scope = {"headers": [(b"cookie", b"theme=dark"), (b"cookie", COOKIE.encode())]}
    assert veneer.asgi.request_cookie(scope) == f"theme=dark; {COOKIE}"
