// `@veneer-ts/ssr/otel`: the OpenTelemetry form of `Telemetry`. It is the only module of the
// package that imports `@opentelemetry/api`, an optional peer dependency. It imports no Node
// built-in, so a host on Workers or on the Edge runtime can use it. It uses the API only: with
// no SDK in the process, each call does nothing.
// The API: https://opentelemetry.io/docs/languages/js/api/ and
// https://opentelemetry.io/docs/languages/js/propagation/
import { context, propagation, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api'
import type { Telemetry } from './telemetry.js'

export type { Telemetry, TelemetrySpan } from './telemetry.js'

/** The name of the tracer of `@veneer-ts/ssr`: `trace.getTracer(TRACER_NAME)`. */
export const TRACER_NAME = '@veneer-ts/ssr'

/**
 * The telemetry of `createSidecarClient` and `createSidecar` with the OpenTelemetry API.
 *
 * - The client writes `traceparent` and `tracestate` from the active context with the global
 *   propagator.
 * - The sidecar reads them with the global propagator and runs each render, island and function
 *   in one server span: `veneer.render`, `veneer.island` or `veneer.function`. The span has the
 *   status of the answer. A 5xx answer and an error make it an error span, with `error.type`
 *   and no message: a message can have data of the app.
 */
export function otelTelemetry(): Telemetry {
  return {
    inject(carrier) {
      propagation.inject(context.active(), carrier)
    },
    async serverSpan(name, carrier, run) {
      const parent = propagation.extract(context.active(), carrier)
      const span = trace.getTracer(TRACER_NAME).startSpan(name, { kind: SpanKind.SERVER }, parent)
      try {
        const status = await context.with(trace.setSpan(parent, span), () => run(span))
        span.setAttribute('http.response.status_code', status)
        if (status >= 500) {
          span.setAttribute('error.type', String(status))
          span.setStatus({ code: SpanStatusCode.ERROR })
        }
        return status
      } catch (error) {
        span.setAttribute('error.type', error instanceof Error ? error.name : 'unknown')
        span.setStatus({ code: SpanStatusCode.ERROR })
        throw error
      } finally {
        span.end()
      }
    },
  }
}
