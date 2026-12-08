"""JS server functions on Django: the setting JS_FUNCTIONS_MANIFEST, the merged manifest of
`manage.py veneer_functions`, and the host cases of
packages/ssr/tests/fixtures/function-forward.json through the test client, with the CSRF check
and a fake sidecar on a real port.

The env var VENEER_ROOT sets the root of the monorepo.
"""

from __future__ import annotations

import json
import logging
import os
from pathlib import Path
from typing import Any

import pytest
from django.apps import apps
from django.conf import settings as django_settings
from django.core.management import call_command
from django.middleware.csrf import get_token
from django.test import Client
from django.urls import path
from veneer.functions import Functions, ManifestError

import veneer_django
from veneer_django.functions import registry

ROOT = Path(os.environ.get("VENEER_ROOT") or Path(__file__).resolve().parents[3])
FIXTURES = ROOT / "packages" / "ssr" / "tests" / "fixtures"
FORWARD = json.loads((FIXTURES / "function-forward.json").read_text(encoding="utf-8"))
HOST_MANIFEST = json.loads((FIXTURES / "function-manifest.json").read_text(encoding="utf-8"))
HOST = FORWARD["host"]
TOKEN = HOST["token"]

urlpatterns = [path("_veneer/fn/<str:name>", veneer_django.functions_view)]

#: The context that `context()` gives in the test that runs now.
CONTEXT: dict[str, Any] = {"value": {}, "calls": 0}


def context(request: Any) -> Any:
    CONTEXT["calls"] += 1
    return CONTEXT["value"]


def nothing(request) -> None:
    return None


@pytest.fixture
def js_manifest(tmp_path: Path) -> Path:
    path = tmp_path / "js-functions.json"
    path.write_text(json.dumps(FORWARD["manifest"]), encoding="utf-8")
    return path


@pytest.fixture
def loaded(monkeypatch, settings, js_manifest) -> Path:
    """The registry of the project, with the JS manifest of the setting, as at boot."""
    host = Functions()
    host.function(nothing)
    entries = {name: entry for name, entry in registry.entries.items() if entry.runtime == "host"}
    entries.setdefault("nothing", host.entries["nothing"])
    monkeypatch.setattr(registry, "entries", entries)
    settings.VENEER = {"JS_FUNCTIONS_MANIFEST": str(js_manifest)}
    apps.get_app_config("veneer_django").ready()
    return js_manifest


def test_the_app_reads_the_js_manifest_of_the_setting(loaded):
    assert {"echo-js", "fail-js", "refresh-js", "slow-js"} <= set(registry.entries)


def test_the_command_writes_the_merged_manifest(loaded, monkeypatch, tmp_path):
    from veneer.functions import Entry

    # Only the functions of function-manifest.json and of the JS manifest.
    host_entries = {
        entry["name"]: Entry(entry["name"], None, None, entry["args"], entry["result"])
        for entry in HOST_MANIFEST["functions"]
    }
    js_entries = {name: e for name, e in registry.entries.items() if e.runtime == "js"}
    monkeypatch.setattr(registry, "entries", {**host_entries, **js_entries})
    out = tmp_path / "server-functions.json"
    call_command("veneer_functions", out=str(out))
    entries = HOST_MANIFEST["functions"] + FORWARD["manifest"]["functions"]
    manifest = {"version": 1, "functions": sorted(entries, key=lambda entry: entry["name"])}
    assert out.read_bytes() == (json.dumps(manifest, indent=2, sort_keys=True) + "\n").encode()


def test_a_bad_js_manifest_stops_the_app(monkeypatch, settings, tmp_path):
    monkeypatch.setattr(registry, "entries", {})
    bad = tmp_path / "bad.json"
    bad.write_text('{"version": 2, "functions": []}', encoding="utf-8")
    settings.VENEER = {"JS_FUNCTIONS_MANIFEST": str(bad)}
    with pytest.raises(ManifestError, match="version must be 1"):
        apps.get_app_config("veneer_django").ready()


def test_a_name_in_both_manifests_stops_the_app(monkeypatch, settings, js_manifest):
    def echo_js(request) -> None:
        return None

    host = Functions()
    host.function(echo_js)
    monkeypatch.setattr(registry, "entries", dict(host.entries))
    settings.VENEER = {"JS_FUNCTIONS_MANIFEST": str(js_manifest)}
    with pytest.raises(ValueError, match="two server functions have the name echo-js"):
        apps.get_app_config("veneer_django").ready()


@pytest.fixture
def client(settings, rf, loaded):
    settings.ROOT_URLCONF = __name__
    settings.ALLOWED_HOSTS = ["app.test"]
    client = Client(enforce_csrf_checks=True)
    page = rf.get("/")
    client.token = get_token(page)
    client.cookies[django_settings.CSRF_COOKIE_NAME] = page.META["CSRF_COOKIE"]
    return client


def expected_log_lines(case: dict[str, Any]) -> int:
    if case["sidecarRequest"] is None:
        return 0
    return 0 if case["sidecarAnswer"] == case["response"] else 1


@pytest.mark.parametrize("case", HOST["cases"], ids=lambda case: case["name"])
def test_each_host_case(case, client, settings, sidecar, refused_url, caplog):
    answer = case.get("sidecarAnswer")
    if answer == "timeout":
        sidecar.hold = True
    elif isinstance(answer, dict):
        sidecar.reply = (answer["status"], "application/json", answer["body"].encode("utf-8"))
    settings.VENEER = {
        **settings.VENEER,
        "SIDECAR_URL": refused_url if answer == "refused" else sidecar.url,
        "TOKEN": TOKEN,
        "FUNCTION_TIMEOUT": HOST["hostTimeoutMs"] / 1000,
        "FUNCTION_CONTEXT": f"{__name__}.context",
    }
    CONTEXT.update(value=case["context"], calls=0)
    request = case["request"]
    headers = {
        name: client.token if value == "{csrf}" else value
        for name, value in request["headers"].items()
        if name != "content-type"
    }
    with caplog.at_level(logging.INFO, logger="veneer"):
        response = client.generic(
            request["method"],
            request["path"],
            request["body"].encode("utf-8"),
            headers=headers,
            CONTENT_TYPE=request["headers"].get("content-type", ""),
        )
    assert (response.status_code, response.content) == (
        case["response"]["status"],
        case["response"]["body"].encode("utf-8"),
    )
    assert response["Content-Type"] == "application/json"
    assert response["Cache-Control"] == "no-store"
    expected = case["sidecarRequest"]
    if expected is None or answer == "refused":
        assert sidecar.requests == []
    else:
        assert len(sidecar.requests) == 1
        sent = sidecar.requests[0]
        assert (sent.method, sent.path, sent.json()) == ("POST", "/function", expected)
        assert sent.headers["authorization"] == f"Bearer {TOKEN}"
        assert sent.headers["content-type"] == "application/json"
    assert CONTEXT["calls"] == (0 if expected is None else 1)
    lines = [record for record in caplog.records if record.name == "veneer"]
    assert len(lines) == expected_log_lines(case)
    assert TOKEN not in caplog.text


def test_a_context_that_is_not_an_object_gives_500(client, settings, sidecar, caplog):
    settings.VENEER = {
        **settings.VENEER,
        "SIDECAR_URL": sidecar.url,
        "FUNCTION_CONTEXT": lambda request: "ann",
    }
    with caplog.at_level(logging.INFO, logger="veneer"):
        response = client.post(
            "/_veneer/fn/echo-js",
            b'{"args":{"text":"Hi"}}',
            content_type="application/json",
            headers={"origin": "http://app.test", "x-csrf-token": client.token},
            HTTP_HOST="app.test",
        )
    assert (response.status_code, response.content) == (
        500,
        b'{"ok":false,"error":{"kind":"failed"}}',
    )
    assert sidecar.requests == []
    assert "the context of the server function echo-js failed" in caplog.text
