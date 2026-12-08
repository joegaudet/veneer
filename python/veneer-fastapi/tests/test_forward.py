"""JS server functions on FastAPI: the host cases of
packages/ssr/tests/fixtures/function-forward.json through the TestClient, with a fake sidecar on
a real port, and the merged manifest of the command.

The env var VENEER_ROOT sets the root of the monorepo.
"""

from __future__ import annotations

import json
import logging
import os
import sys
import types
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient
from veneer import Config
from veneer.functions.__main__ import main

from veneer_fastapi.server_functions import FastAPIFunctions

TESTS = Path(__file__).resolve().parent
ROOT = Path(os.environ.get("VENEER_ROOT") or TESTS.parents[2])
FIXTURES = ROOT / "packages" / "ssr" / "tests" / "fixtures"
FORWARD = json.loads((FIXTURES / "function-forward.json").read_text(encoding="utf-8"))
HOST = FORWARD["host"]
TOKEN = HOST["token"]


@pytest.fixture
def js_manifest(tmp_path: Path) -> Path:
    path = tmp_path / "js-functions.json"
    path.write_text(json.dumps(FORWARD["manifest"]), encoding="utf-8")
    return path


def registry_with(js_manifest: Path) -> FastAPIFunctions:
    registry = FastAPIFunctions(js_manifest=js_manifest)

    @registry.function
    def nothing() -> None:
        return None

    return registry


def expected_log_lines(case: dict[str, Any]) -> int:
    if case["sidecarRequest"] is None:
        return 0
    return 0 if case["sidecarAnswer"] == case["response"] else 1


@pytest.mark.parametrize("case", HOST["cases"], ids=lambda case: case["name"])
def test_each_host_case(case, js_manifest, sidecar, refused_url, caplog):
    answer = case.get("sidecarAnswer")
    if answer == "timeout":
        sidecar.hold = True
    elif isinstance(answer, dict):
        sidecar.reply = (answer["status"], "application/json", answer["body"].encode("utf-8"))
    calls: list[Request] = []

    async def context(request: Request) -> Any:
        calls.append(request)
        return case["context"]

    config = Config(
        sidecar_url=refused_url if answer == "refused" else sidecar.url,
        token=TOKEN,
        function_timeout=HOST["hostTimeoutMs"] / 1000,
    )
    app = FastAPI()
    app.include_router(registry_with(js_manifest).router(config=config, context=context))
    request = case["request"]
    with caplog.at_level(logging.INFO, logger="veneer"):
        response = TestClient(app, base_url="http://app.test").request(
            request["method"],
            request["path"],
            content=request["body"].encode("utf-8"),
            headers=request["headers"],
        )
    assert (response.status_code, response.content) == (
        case["response"]["status"],
        case["response"]["body"].encode("utf-8"),
    )
    assert response.headers["content-type"] == "application/json"
    assert response.headers["cache-control"] == "no-store"
    expected = case["sidecarRequest"]
    if expected is None or answer == "refused":
        assert sidecar.requests == []
    else:
        assert len(sidecar.requests) == 1
        sent = sidecar.requests[0]
        assert (sent.method, sent.path, sent.json()) == ("POST", "/function", expected)
        assert sent.headers["authorization"] == f"Bearer {TOKEN}"
        assert sent.headers["content-type"] == "application/json"
    assert len(calls) == (0 if expected is None else 1)
    lines = [record for record in caplog.records if record.name == "veneer"]
    assert len(lines) == expected_log_lines(case)
    assert TOKEN not in caplog.text


def test_a_sync_context_and_the_default_context(js_manifest, sidecar):
    sidecar.reply = (200, "application/json", b'{"ok":true,"value":null,"refresh":false}')
    headers = {"origin": "http://app.test", "veneer-function": "1"}
    headers["content-type"] = "application/json"
    for context, sent in [(lambda request: {"user": "ann"}, {"user": "ann"}), (None, {})]:
        app = FastAPI()
        router = registry_with(js_manifest).router(
            config=Config(sidecar_url=sidecar.url), context=context
        )
        app.include_router(router)
        client = TestClient(app, base_url="http://app.test")
        response = client.post("/_veneer/fn/refresh-js", content=b'{"args":{}}', headers=headers)
        assert response.status_code == 200
        assert sidecar.requests.pop().json()["context"] == sent


def test_the_command_writes_the_merged_manifest(js_manifest, monkeypatch, tmp_path, capsys):
    registry = registry_with(js_manifest)
    monkeypatch.setitem(sys.modules, "js_fixture", types.SimpleNamespace(functions=registry))
    assert main(["js_fixture"]) == 0
    names = [entry["name"] for entry in json.loads(capsys.readouterr().out)["functions"]]
    assert names == ["echo-js", "fail-js", "nothing", "refresh-js", "slow-js"]
