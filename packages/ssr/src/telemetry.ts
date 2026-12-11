// The telemetry of the hop from the host to the sidecar. This module imports nothing, so the
// root entry and `@veneer-ts/ssr/fetch` keep their import rules. `otelTelemetry()` of
// `@veneer-ts/ssr/otel` makes a `Telemetry` with the OpenTelemetry API.

/** The span of one request of the sidecar. */
export interface TelemetrySpan {
  /** Sets one attribute of the span. */
  setAttribute(name: string, value: string | number | boolean): unknown
}

/**
 * The trace context and the spans of the hop from the host to the sidecar. Give
 * `otelTelemetry()` of `@veneer-ts/ssr/otel` to `createSidecarClient` and to `createSidecar`.
 */
export interface Telemetry {
  /**
   * Writes the active trace context into the carrier, as the W3C headers `traceparent` and
   * `tracestate`. The client sends only these two headers of the carrier.
   */
  inject(carrier: Record<string, string>): void
  /**
   * Runs `run` in one server span with the name `name`. The parent of the span is the trace
   * context of the carrier: the `traceparent` and `tracestate` headers of the request, and no
   * other header. `run` gives the HTTP status of the answer.
   */
  serverSpan(
    name: string,
    carrier: Record<string, string>,
    run: (span: TelemetrySpan) => Promise<number>,
  ): Promise<number>
}

/** The headers of the W3C Trace Context: https://www.w3.org/TR/trace-context/ */
export const TRACE_HEADERS = ['traceparent', 'tracestate'] as const

/** The trace headers of the carrier, and no other key. */
export function traceHeaders(carrier: Record<string, unknown>): Record<string, string> {
  const headers: Record<string, string> = {}
  for (const name of TRACE_HEADERS) {
    const value = carrier[name]
    if (typeof value === 'string' && value !== '') headers[name] = value
  }
  return headers
}
