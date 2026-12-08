"""JS server functions: the JS manifest, the merged manifest, and the host cases of
packages/ssr/tests/fixtures/function-forward.json on `veneer.wsgi.functions()` and
`veneer.asgi.functions()`, with a fake sidecar on a real port.

The env var VENEER_ROOT sets the root of the monorepo.
"""

from __future__ import annotations

import io
import json
import logging
import os
import sys
import types
from pathlib import Path
from typing import Any
from wsgiref.util import setup_testing_defaults
from wsgiref.validate import validator

import httpx
import pytest

import veneer
import veneer.asgi
import veneer.wsgi
from veneer.functions import Functions
from veneer.functions.__main__ import main
from veneer.functions.manifest import ManifestError, parse_manifest, read_js_manifest

TESTS = Path(__file__).resolve().parent
ROOT = Path(os.environ.get("VENEER_ROOT") or TESTS.parents[2])
FIXTURES = ROOT / "packages" / "ssr" / "tests" / "fixtures"
FORWARD = json.loads((FIXTURES / "function-forward.json").read_text(encoding="utf-8"))
HOST_MANIFEST = json.loads((FIXTURES / "function-manifest.json").read_text(encoding="utf-8"))
HOST = FORWARD["host"]
TOKEN = HOST["token"]
FAILED = b'{"ok":false,"error":{"kind":"failed"}}'


def merged_manifest_bytes() -> bytes:
    """The merged manifest, as `manifestJson` of `@veneer-ts/ssr` writes it: the functions in
    the order of their names, the keys sorted, two spaces for each level.
    """
    entries = HOST_MANIFEST["functions"] + FORWARD["manifest"]["functions"]
    manifest = {"version": 1, "functions": sorted(entries, key=lambda entry: entry["name"])}
    return (json.dumps(manifest, indent=2, sort_keys=True) + "\n").encode("utf-8")


@pytest.fixture
def js_manifest(tmp_path: Path) -> Path:
    path = tmp_path / "js-functions.json"
    path.write_text(json.dumps(FORWARD["manifest"]), encoding="utf-8")
    return path


def nothing(target) -> None:
    return None


def registry_with(js_manifest: Path) -> Functions:
    registry = Functions(js_manifest=js_manifest)
    registry.function(nothing)
    return registry


# ---------- the JS manifest ----------


def test_the_fixture_has_the_cases_of_each_answer():
    answers = [case.get("sidecarAnswer") for case in HOST["cases"]]
    assert "refused" in answers and "timeout" in answers and None in answers


def test_the_registry_reads_the_js_manifest(js_manifest):
    registry = Functions(js_manifest=js_manifest)
    assert sorted(registry.entries) == ["echo-js", "fail-js", "refresh-js", "slow-js"]
    assert {entry.runtime for entry in registry.entries.values()} == {"js"}


def test_the_manifest_command_merges_the_js_entries(js_manifest, monkeypatch, tmp_path):
    from fixture_functions import functions

    registry = Functions(js_manifest=js_manifest)
    registry.entries.update(functions.entries)
    monkeypatch.setitem(sys.modules, "js_fixture", types.SimpleNamespace(functions=registry))
    out = tmp_path / "server-functions.json"
    assert main(["js_fixture", "--out", str(out)]) == 0
    assert out.read_bytes() == merged_manifest_bytes()


def test_a_name_in_both_manifests_is_an_error(js_manifest):
    def echo_js(target) -> None:
        return None

    registry = Functions(js_manifest=js_manifest)
    with pytest.raises(ValueError, match="two server functions have the name echo-js"):
        registry.function(echo_js)
    first = Functions()
    first.function(echo_js)
    with pytest.raises(ValueError, match="two server functions have the name echo-js"):
        first.load_js_manifest(js_manifest)
    assert list(first.entries) == ["echo-js"]


def write(tmp_path: Path, value: Any) -> Path:
    path = tmp_path / "bad.json"
    path.write_text(value if isinstance(value, str) else json.dumps(value), encoding="utf-8")
    return path


def one(**fields: Any) -> dict[str, Any]:
    entry = {"name": "f", "runtime": "js", "args": NO_ARGS, "result": {"type": "null"}, **fields}
    return {"version": 1, "functions": [entry]}


NO_ARGS = {"type": "object", "properties": {}, "required": [], "additionalProperties": False}


@pytest.mark.parametrize(
    ("value", "message"),
    [
        ("{nope", "is not JSON"),
        ('{"version": 1, "functions": [NaN]}', "is not JSON"),
        (one(runtime="host"), 'f: runtime must be "js" in a JS manifest'),
        (one(runtime="php"), "runtime"),
        (one(name="createComment"), "name must be in kebab case"),
        ({"version": 2, "functions": []}, "version must be 1"),
    ],
)
def test_a_bad_js_manifest_is_an_error_with_its_path(tmp_path, value, message):
    path = write(tmp_path, value)
    with pytest.raises(ManifestError, match=message) as error:
        Functions(js_manifest=path)
    assert str(path) in str(error.value)
    with pytest.raises(ManifestError):
        read_js_manifest(path)


def with_result(result: Any) -> dict[str, Any]:
    return one(result=result)


# The cases of `parseManifest` in packages/ssr/tests/functions.test.ts.
@pytest.mark.parametrize(
    ("schema", "message"),
    [
        ({"type": "string", "format": "email"}, r"result: .*format"),
        ({"oneOf": [{"type": "string"}]}, r"result: .*oneOf"),
        ({"type": "date"}, r"result: .*type"),
        ({"type": ["string", "integer"]}, r"result: .*type"),
        ({"type": ["null", "string"]}, r"result: .*type"),
        ({"type": "string", "minLength": -1}, r"result: .*minLength"),
        ({"type": "string", "minLength": 1.5}, r"result: .*minLength"),
        ({"type": "string", "minLength": True}, r"result: .*minLength"),
        ({"type": "integer", "minLength": 1}, r"result: .*minLength"),
        ({"type": "number", "minimum": "1"}, r"result: .*minimum"),
        ({"type": "number", "minimum": False}, r"result: .*minimum"),
        ({"type": "integer", "minimum": 2, "maximum": 1}, r"result: .*minimum"),
        ({"type": "array"}, r"result: .*items"),
        ({"type": "array", "items": {"type": "x"}}, r"result\.items: .*type"),
        ({"enum": []}, r"result: .*enum"),
        ({"enum": [1.5]}, r"result: .*enum"),
        ({"enum": [True]}, r"result: .*enum"),
        ({"enum": [{}]}, r"result: .*enum"),
        ({"enum": ["a", "a"]}, r"result: .*enum"),
        ({"type": "object", "properties": {}, "required": []}, r"result: .*additionalProperties"),
        (
            {"type": "object", "properties": {}, "required": [], "additionalProperties": True},
            r"result: .*additionalProperties",
        ),
        (
            {"type": "object", "properties": {}, "required": ["a"], "additionalProperties": False},
            r"result: .*required",
        ),
        (
            {"type": "object", "properties": {}, "required": [1], "additionalProperties": False},
            r"result: .*required",
        ),
        (
            {
                "type": "object",
                "properties": {"postId": {"type": "integer"}},
                "required": [],
                "additionalProperties": False,
            },
            r"result: .*postId.*kebab",
        ),
    ],
)
def test_a_schema_outside_the_subset_is_an_error(schema, message):
    with pytest.raises(ManifestError, match=message):
        parse_manifest(with_result(schema))


def test_args_that_are_not_an_object_schema_are_an_error():
    with pytest.raises(ManifestError, match=r"f\.args: .*object"):
        parse_manifest(one(args={"type": "string"}))


@pytest.mark.parametrize(
    ("value", "message"),
    [
        ([], "a manifest must be an object"),
        ({"version": 1, "functions": {}}, "functions must be a list"),
        ({"version": 1, "functions": [], "extra": 1}, "extra"),
        ({"version": 1, "functions": [one()["functions"][0]] * 2}, "two functions"),
    ],
)
def test_a_bad_manifest_is_an_error(value, message):
    with pytest.raises(ManifestError, match=message):
        parse_manifest(value)


def test_a_good_manifest_keeps_each_schema():
    manifest = parse_manifest(FORWARD["manifest"])
    assert manifest == FORWARD["manifest"]
    assert parse_manifest(HOST_MANIFEST) == HOST_MANIFEST


# ---------- the host cases ----------


def expected_log_lines(case: dict[str, Any]) -> int:
    """One log line for each 500 that the sidecar did not give."""
    if case["sidecarRequest"] is None:
        return 0
    answer = case["sidecarAnswer"]
    relayed = isinstance(answer, dict) and answer == case["response"]
    return 0 if relayed else 1


def sidecar_url(case: dict[str, Any], sidecar: Any, refused_url: str) -> str:
    answer = case.get("sidecarAnswer")
    if answer == "refused":
        return refused_url
    if answer == "timeout":
        sidecar.hold = True
    elif isinstance(answer, dict):
        sidecar.reply = (answer["status"], "application/json", answer["body"].encode("utf-8"))
    return sidecar.url


def check_sidecar(case: dict[str, Any], sidecar: Any, caplog: Any, calls: list[Any]) -> None:
    """The request that the fake sidecar got, the calls of the context and the log lines."""
    expected = case["sidecarRequest"]
    sent = [] if case.get("sidecarAnswer") == "refused" else sidecar.requests
    if expected is None or case.get("sidecarAnswer") == "refused":
        assert sent == []
    else:
        assert len(sent) == 1
        assert (sent[0].method, sent[0].path) == ("POST", "/function")
        assert sent[0].json() == expected
        assert sent[0].headers["authorization"] == f"Bearer {TOKEN}"
        assert sent[0].headers["content-type"] == "application/json"
    assert len(calls) == (0 if expected is None else 1)
    lines = [record for record in caplog.records if record.name == "veneer"]
    assert len(lines) == expected_log_lines(case)
    assert TOKEN not in caplog.text


def config_of(url: str) -> veneer.Config:
    return veneer.Config(
        sidecar_url=url, token=TOKEN, function_timeout=HOST["hostTimeoutMs"] / 1000
    )


def not_found(environ: Any, start_response: Any) -> list[bytes]:
    start_response("404 Not Found", [("content-type", "text/plain")])
    return [b"the app"]


@pytest.mark.parametrize("case", HOST["cases"], ids=lambda case: case["name"])
def test_each_host_case_on_wsgi(case, js_manifest, sidecar, refused_url, caplog):
    calls: list[Any] = []

    def context(environ: Any) -> Any:
        calls.append(environ)
        return case["context"]

    app = veneer.wsgi.functions(
        registry_with(js_manifest),
        not_found,
        config=config_of(sidecar_url(case, sidecar, refused_url)),
        context=context,
    )
    request = case["request"]
    body = request["body"].encode("utf-8")
    environ: dict[str, Any] = {}
    setup_testing_defaults(environ)
    environ.update(
        REQUEST_METHOD=request["method"],
        PATH_INFO=request["path"],
        QUERY_STRING="",
        CONTENT_LENGTH=str(len(body)),
        **{"wsgi.input": io.BytesIO(body)},
    )
    for name, value in request["headers"].items():
        key = name.upper().replace("-", "_")
        environ[key if key == "CONTENT_TYPE" else f"HTTP_{key}"] = value
    started: dict[str, Any] = {}

    def start_response(status: str, headers: list[tuple[str, str]], exc_info: Any = None) -> Any:
        started.update(status=int(status.split()[0]), headers=dict(headers))

    with caplog.at_level(logging.INFO, logger="veneer"):
        chunks = validator(app)(environ, start_response)
        answer = b"".join(chunks)
        chunks.close()
    assert (started["status"], answer) == (
        case["response"]["status"],
        case["response"]["body"].encode("utf-8"),
    )
    assert started["headers"]["content-type"] == "application/json"
    assert started["headers"]["cache-control"] == "no-store"
    check_sidecar(case, sidecar, caplog, calls)


@pytest.mark.anyio
@pytest.mark.parametrize("case", HOST["cases"], ids=lambda case: case["name"])
async def test_each_host_case_on_asgi(case, js_manifest, sidecar, refused_url, caplog):
    calls: list[Any] = []

    async def context(scope: Any) -> Any:
        calls.append(scope)
        return case["context"]

    app = veneer.asgi.functions(
        registry_with(js_manifest),
        not_found,
        config=config_of(sidecar_url(case, sidecar, refused_url)),
        context=context,
    )
    request = case["request"]
    transport = httpx.ASGITransport(app=app)
    with caplog.at_level(logging.INFO, logger="veneer"):
        async with httpx.AsyncClient(transport=transport, base_url="http://app.test") as client:
            response = await client.request(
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
    check_sidecar(case, sidecar, caplog, calls)


# ---------- the context ----------

ECHO = {
    "path": "/_veneer/fn/echo-js",
    "headers": {
        "origin": "http://app.test",
        "veneer-function": "1",
        "content-type": "application/json",
    },
    "body": b'{"args":{"text":"Hi"}}',
}


def call_wsgi(app: Any) -> tuple[str, bytes]:
    environ: dict[str, Any] = {}
    setup_testing_defaults(environ)
    environ.update(
        REQUEST_METHOD="POST",
        PATH_INFO=ECHO["path"],
        HTTP_HOST="app.test",
        HTTP_ORIGIN="http://app.test",
        HTTP_VENEER_FUNCTION="1",
        CONTENT_TYPE="application/json",
        CONTENT_LENGTH=str(len(ECHO["body"])),
        **{"wsgi.input": io.BytesIO(ECHO["body"])},
    )
    status: list[str] = []
    body = b"".join(app(environ, lambda s, h, e=None: status.append(s)))
    return status[0], body


def secret_context(target: Any) -> Any:
    raise RuntimeError("the context failed")


@pytest.mark.parametrize(
    "context",
    [lambda target: ["not", "an", "object"], lambda target: {"at": object()}, secret_context],
    ids=["a list", "a value that is not JSON", "an exception"],
)
def test_a_bad_context_gives_500_and_one_log_line(context, js_manifest, sidecar, caplog):
    app = veneer.wsgi.functions(
        registry_with(js_manifest), not_found, config=config_of(sidecar.url), context=context
    )
    with caplog.at_level(logging.INFO, logger="veneer"):
        assert call_wsgi(app) == ("500 Internal Server Error", FAILED)
    assert sidecar.requests == []
    assert len([record for record in caplog.records if record.name == "veneer"]) == 1
    assert "the context of the server function echo-js" in caplog.text


def test_the_default_context_is_an_empty_object(js_manifest, sidecar):
    sidecar.reply = (200, "application/json", b'{"ok":true,"value":null,"refresh":false}')
    app = veneer.wsgi.functions(
        registry_with(js_manifest), not_found, config=config_of(sidecar.url)
    )
    assert call_wsgi(app)[0] == "200 OK"
    assert sidecar.requests[0].json()["context"] == {}


def test_the_time_limit_of_a_function_is_not_the_render_time_limit():
    config = veneer.Config()
    assert (config.timeout, config.function_timeout) == (2, 12)
