"""Server functions on Django: the shared fixtures of @veneer-ts/ssr through the test client,
the manifest command, and the CSRF token in the state script.

The fixtures are packages/ssr/tests/fixtures/function-calls.json and function-manifest.json.
Each case of the kind "all" or "csrf" must give the same status and the same body bytes. The
env var VENEER_ROOT sets the root of the monorepo.
"""

from __future__ import annotations

import json
import logging
import os
import re
from pathlib import Path
from typing import Annotated, Literal

import pytest
from django.conf import settings as django_settings
from django.core.management import call_command
from django.middleware.csrf import get_token
from django.test import Client
from django.urls import path
from pydantic import BaseModel, Field, field_validator
from veneer.functions import Functions

import veneer_django

ROOT = Path(os.environ.get("VENEER_ROOT") or Path(__file__).resolve().parents[3])
FIXTURES = ROOT / "packages" / "ssr" / "tests" / "fixtures"
CALLS = json.loads((FIXTURES / "function-calls.json").read_text(encoding="utf-8"))
MANIFEST = (FIXTURES / "function-manifest.json").read_bytes()
CASES = [case for case in CALLS["cases"] if case["hosts"] in ("all", "csrf")]

urlpatterns = [path("_veneer/fn/<str:name>", veneer_django.functions_view)]


class NewComment(BaseModel):
    post_id: int = Field(ge=1)
    body: str = Field(min_length=1, max_length=2000)


class CommentOut(BaseModel):
    id: int
    body: str


class Author(BaseModel):
    name: str
    user_id: int = None  # optional, and not null


class Echo(BaseModel):
    text: str
    tags: list[Annotated[str, Field(min_length=1)]] = Field(max_length=3)
    flag: bool
    ratio: float
    color: Literal["red", "green", "blue"]
    count: int = Field(default=None, ge=0, le=10)
    note: str | None = Field(default=None, max_length=20)
    author: Author


class Leak(BaseModel):
    id: int


@veneer_django.function
def bad_result(request) -> int:
    return "three"


@veneer_django.function
def create_comment(request, args: NewComment) -> CommentOut:
    veneer_django.refresh(request)
    return CommentOut(id=3, body=args.body)


@veneer_django.function
def echo(request, args: Echo) -> Echo:
    # The keys that the call sent, as the reference host sends back its args: a form leaves out
    # the optional key `note`, and the default None of the model is not in the value.
    return args.model_dump(exclude_unset=True)


@veneer_django.function
def fail(request) -> None:
    raise RuntimeError("secret: the password is hunter2")


@veneer_django.function
def leak(request) -> Leak:
    return {"id": 1, "password_digest": "secret"}


@veneer_django.function
def nothing(request) -> None:
    return None


@pytest.fixture
def client(settings, rf):
    settings.ROOT_URLCONF = __name__
    settings.ALLOWED_HOSTS = ["app.test"]
    client = Client(enforce_csrf_checks=True)
    # The token of a page of this session, and its secret in the CSRF cookie.
    page = rf.get("/")
    client.token = get_token(page)
    client.cookies[django_settings.CSRF_COOKIE_NAME] = page.META["CSRF_COOKIE"]
    return client


def test_the_fixture_has_cases_of_each_kind():
    assert {case["hosts"] for case in CASES} == {"all", "csrf"}


@pytest.mark.parametrize("case", CASES, ids=lambda case: case["name"])
def test_each_case(client, case):
    request = case["request"]
    headers = {
        name: client.token if value == "{csrf}" else value
        for name, value in request["headers"].items()
        if name != "content-type"
    }
    body = request["body"].encode("utf-8").ljust(request.get("padTo", 0), b" ")
    response = client.generic(
        request["method"],
        request["path"],
        body,
        headers=headers,
        CONTENT_TYPE=request["headers"].get("content-type", ""),
    )
    assert response.status_code == case["response"]["status"]
    assert response.content == case["response"]["body"].encode("utf-8")
    assert response["Content-Type"] == "application/json"
    assert response["Cache-Control"] == "no-store"


def test_the_command_writes_the_manifest(tmp_path):
    out = tmp_path / "server-functions.json"
    call_command("veneer_functions", out=str(out))
    assert out.read_bytes() == MANIFEST


def test_a_page_has_the_csrf_token_in_the_state(settings, sidecar, rf):
    settings.VENEER = {"SIDECAR_URL": sidecar.url, "TIMEOUT": 1}
    sidecar.answer_result()
    html = veneer_django.render(rf.get("/posts/1")).content.decode("utf-8")
    state = json.loads(re.search(r'id="veneer-state">(.*?)</script>', html).group(1))
    assert list(state) == ["url", "props", "csrf", "csrfField"]
    assert len(state["csrf"]) == 64
    assert state["csrfField"] == "csrfmiddlewaretoken"
    assert sidecar.requests[0].json()["csrf"] == {
        "field": "csrfmiddlewaretoken",
        "token": state["csrf"],
    }


# ---------- an exception after the schema check ----------


class Picky(BaseModel):
    n: int

    @field_validator("n")
    @classmethod
    def refuse(cls, value: int) -> int:
        raise RuntimeError("secret: the password is hunter2")


class Out(BaseModel):
    id: int


class BrokenOut:
    @property
    def id(self) -> int:
        raise RuntimeError("secret: the password is hunter2")


# A registry of their own, so the manifest of the command has only the six functions.
broken = Functions()


@broken.function
def picky(request, args: Picky) -> None:
    return None


@broken.function
def broken_result(request) -> Out:
    return BrokenOut()


@pytest.mark.parametrize(
    ("name", "body"), [("picky", b'{"args":{"n":1}}'), ("broken-result", b'{"args":{}}')]
)
def test_an_exception_after_the_schema_check_gives_500(client, monkeypatch, caplog, name, body):
    monkeypatch.setitem(veneer_django.functions.registry.entries, name, broken.entries[name])
    with caplog.at_level(logging.ERROR, logger="veneer"):
        response = client.post(
            f"/_veneer/fn/{name}",
            body,
            content_type="application/json",
            headers={"origin": "http://app.test", "x-csrf-token": client.token},
            HTTP_HOST="app.test",
        )
    assert (response.status_code, response.content) == (
        500,
        b'{"ok":false,"error":{"kind":"failed"}}',
    )
    assert "RuntimeError: secret: the password is hunter2" in caplog.text
