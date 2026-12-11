// The OpenTelemetry SDK of a `veneer-sidecar` process in a test: `node --import` loads it before
// the CLI. It registers the W3C propagator, a context manager and a provider that writes each
// span that ends to stderr, as `span JSON`.
import process from 'node:process'
import { context, propagation, trace } from '@opentelemetry/api'
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks'
import { W3CTraceContextPropagator } from '@opentelemetry/core'
import { BasicTracerProvider } from '@opentelemetry/sdk-trace-base'

const toStderr = {
  onStart() {},
  onEnd(span) {
    const line = {
      name: span.name,
      scope: span.instrumentationScope.name,
      traceId: span.spanContext().traceId,
      parentSpanId: span.parentSpanContext?.spanId,
      attributes: span.attributes,
    }
    process.stderr.write(`span ${JSON.stringify(line)}\n`)
  },
  forceFlush: async () => {},
  shutdown: async () => {},
}

context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable())
propagation.setGlobalPropagator(new W3CTraceContextPropagator())
trace.setGlobalTracerProvider(new BasicTracerProvider({ spanProcessors: [toStderr] }))
