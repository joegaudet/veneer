"""The clients send the trace context of the host to the sidecar.

The shared cases of @veneer-ts/ssr (packages/ssr/tests/fixtures/trace-context.json) are the
reference: each host adapter sends the same headers. VENEER_ROOT sets the root of the monorepo.
"""

import json
import os
import subprocess
import sys
from pathlib import Path

import anyio
import pytest
from opentelemetry import propagate, trace
from opentelemetry.trace import NonRecordingSpan, SpanContext, TraceFlags, TraceState

from veneer import Client
from veneer.aio import AsyncClient
from veneer.tracecontext import TRACE_HEADERS, trace_headers

ROOT = Path(os.environ.get("VENEER_ROOT") or Path(__file__).resolve().parents[3])
SHARED_FIXTURE = ROOT / "packages" / "ssr" / "tests" / "fixtures" / "trace-context.json"
CASES = json.loads(SHARED_FIXTURE.read_text(encoding="utf-8"))
TOKEN = "a-token-of-the-sidecar-0123456789abcdef"
FUNCTION_BODY = b'{"name":"a","args":{},"context":{}}'


def active(span):
    """The span of the case as the active span: a context manager."""
    context = SpanContext(
        trace_id=int(span["traceId"], 16),
        span_id=int(span["spanId"], 16),
        is_remote=False,
        trace_flags=TraceFlags(TraceFlags.SAMPLED if span["sampled"] else TraceFlags.DEFAULT),
        trace_state=TraceState.from_header([span["tracestate"]]),
    )
    return trace.use_span(NonRecordingSpan(context))


def sent(request):
    return {name: value for name, value in request.headers.items() if name in TRACE_HEADERS}


def call_sync(sidecar):
    client = Client(sidecar.url, timeout=1, token=TOKEN)
    sidecar.answer_result()
    client.render("/a")
    sidecar.answer_json(200, {"status": 200, "html": "<p></p>"})
    client.island("Card")
    client.function(FUNCTION_BODY)


def call_async(sidecar):
    client = AsyncClient(sidecar.url, timeout=1, token=TOKEN)

    async def run():
        sidecar.answer_result()
        await client.render("/a")
        sidecar.answer_json(200, {"status": 200, "html": "<p></p>"})
        await client.island("Card")
        await client.function(FUNCTION_BODY)

    anyio.run(run)


def test_the_fixture_has_cases():
    assert len(CASES) >= 4


@pytest.mark.parametrize("call", [call_sync, call_async])
@pytest.mark.parametrize("case", CASES, ids=[case["name"] for case in CASES])
def test_render_island_and_function_send_the_headers(case, call, sidecar):
    if case["span"] is None:
        call(sidecar)
    else:
        with active(case["span"]):
            call(sidecar)

    assert [request.path for request in sidecar.requests] == ["/render", "/island", "/function"]
    for request in sidecar.requests:
        assert sent(request) == case["headers"], request.path
        assert request.headers["authorization"] == f"Bearer {TOKEN}"


def test_health_has_no_trace_header(sidecar):
    with active(CASES[0]["span"]):
        assert Client(sidecar.url, timeout=1).healthy()
        assert anyio.run(AsyncClient(sidecar.url, timeout=1).healthy)

    assert [sent(request) for request in sidecar.requests] == [{}, {}]


def test_only_the_trace_headers_of_the_propagator_go_to_the_sidecar(sidecar, monkeypatch):
    def inject(carrier, *args, **kwargs):
        carrier["traceparent"] = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01"
        carrier["authorization"] = "Bearer other"
        carrier["baggage"] = "a=b"

    monkeypatch.setattr(propagate, "inject", inject)
    sidecar.answer_result()
    Client(sidecar.url, timeout=1, token=TOKEN).render("/a")

    headers = sidecar.requests[-1].headers
    assert headers["traceparent"] == "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01"
    assert headers["authorization"] == f"Bearer {TOKEN}"
    assert "baggage" not in headers


def test_no_header_with_no_active_span():
    assert trace_headers() == {}


def test_no_header_and_no_error_when_the_environment_has_no_opentelemetry():
    # A new Python process, where the import of opentelemetry fails.
    script = (
        "import sys; sys.modules['opentelemetry'] = None\n"
        "from veneer.tracecontext import trace_headers\n"
        "import veneer; print(trace_headers())"
    )
    output = subprocess.run(
        [sys.executable, "-c", script], capture_output=True, text=True, check=True
    )
    assert output.stdout.strip() == "{}"
