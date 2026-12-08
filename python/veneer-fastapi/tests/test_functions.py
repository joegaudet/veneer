"""Server functions on FastAPI: the shared fixtures of @veneer-ts/ssr through the TestClient,
the dependencies of a function, and the manifest command.

The fixtures are packages/ssr/tests/fixtures/function-calls.json and function-manifest.json.
Each case of the kind "all" or "origin" must give the same status and the same body bytes. The
env var VENEER_ROOT sets the root of the monorepo.
"""

from __future__ import annotations

import json
import logging
import os
import subprocess
import sys
from pathlib import Path

import fastapi_fixture_functions  # noqa: F401  (declares the functions)
import pytest
from fastapi import Depends, FastAPI, Request
from fastapi.testclient import TestClient
from pydantic import BaseModel, field_validator

from veneer_fastapi import functions

TESTS = Path(__file__).resolve().parent
ROOT = Path(os.environ.get("VENEER_ROOT") or TESTS.parents[2])
FIXTURES = ROOT / "packages" / "ssr" / "tests" / "fixtures"
CALLS = json.loads((FIXTURES / "function-calls.json").read_text(encoding="utf-8"))
MANIFEST = (FIXTURES / "function-manifest.json").read_bytes()
CASES = [case for case in CALLS["cases"] if case["hosts"] in ("all", "origin")]


def current_user(request: Request) -> str:
    return "ann" if request.headers["veneer-function"] == "1" else "nobody"


# Not in the fixture module, so the manifest of the command has only the six functions.
@functions.function
async def whoami(user: str = Depends(current_user)) -> str:
    functions.refresh()
    return user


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


@functions.function
def picky(args: Picky) -> None:
    return None


@functions.function
def broken_result() -> Out:
    return BrokenOut()


app = FastAPI()
app.include_router(functions.router(allowed_origins=["https://www.app.test"]))
client = TestClient(app, base_url="http://app.test")


def post(path: str, origin: str = "http://app.test"):
    headers = {"origin": origin, "veneer-function": "1", "content-type": "application/json"}
    return client.post(path, content=b'{"args":{}}', headers=headers)


@pytest.mark.parametrize("case", CASES, ids=lambda case: case["name"])
def test_each_case(case):
    request = case["request"]
    body = request["body"].encode("utf-8").ljust(request.get("padTo", 0), b" ")
    response = client.request(
        request["method"], request["path"], content=body, headers=request["headers"]
    )
    assert response.status_code == case["response"]["status"]
    assert response.content == case["response"]["body"].encode("utf-8")
    assert response.headers["content-type"] == "application/json"
    assert response.headers["cache-control"] == "no-store"


def test_a_function_gets_its_dependencies():
    response = post("/_veneer/fn/whoami")
    assert response.content == b'{"ok":true,"value":"ann","refresh":true}'


def test_a_dependency_runs_only_after_the_checks():
    # With no Veneer-Function header, current_user would raise a KeyError (500).
    response = client.post(
        "/_veneer/fn/whoami", content=b'{"args":{}}', headers={"origin": "http://app.test"}
    )
    assert response.status_code == 403


def test_a_configured_origin_passes():
    assert post("/_veneer/fn/nothing", origin="https://www.app.test").status_code == 200


def test_refresh_out_of_a_call_is_an_error():
    with pytest.raises(RuntimeError, match="only in a server function"):
        functions.refresh()


def test_the_command_writes_the_manifest(tmp_path):
    out = tmp_path / "server-functions.json"
    command = [sys.executable, "-m", "veneer.functions", "fastapi_fixture_functions"]
    subprocess.run([*command, "--out", str(out)], cwd=TESTS, check=True)
    assert out.read_bytes() == MANIFEST


@pytest.mark.parametrize(
    ("path", "body"),
    [("/_veneer/fn/picky", b'{"args":{"n":1}}'), ("/_veneer/fn/broken-result", b'{"args":{}}')],
)
def test_an_exception_after_the_schema_check_gives_500(path, body, caplog):
    headers = {"origin": "http://app.test", "veneer-function": "1"}
    headers["content-type"] = "application/json"
    with caplog.at_level(logging.ERROR, logger="veneer"):
        response = client.post(path, content=body, headers=headers)
    assert (response.status_code, response.content) == (
        500,
        b'{"ok":false,"error":{"kind":"failed"}}',
    )
    assert "RuntimeError: secret: the password is hunter2" in caplog.text
