"""The trace context of the request to the sidecar: the W3C headers `traceparent` and
`tracestate` (https://www.w3.org/TR/trace-context/) of the active OpenTelemetry context. The
span of the sidecar is then a child of the span of the host.

The package has no dependency on OpenTelemetry. It uses the API package (`opentelemetry-api`)
only when the environment has it: `opentelemetry.propagate.inject`, as
https://opentelemetry.io/docs/languages/python/propagation/ tells. With no OpenTelemetry, or
with no active span, there is no header.
"""

from __future__ import annotations

try:
    from opentelemetry import propagate as _propagate
except ImportError:  # The environment has no opentelemetry-api.
    _propagate = None

#: The headers of the W3C Trace Context.
TRACE_HEADERS = ("traceparent", "tracestate")


def trace_headers() -> dict[str, str]:
    """The trace headers of the active context: `{}`, or `traceparent` and, when the trace has a
    state, `tracestate`. No other header of the propagator goes to the sidecar.
    """
    if _propagate is None:
        return {}
    carrier: dict[str, str] = {}
    _propagate.inject(carrier)
    return {
        name: carrier[name]
        for name in TRACE_HEADERS
        if isinstance(carrier.get(name), str) and carrier[name]
    }
