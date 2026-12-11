---
'@veneer-ts/ssr': minor
---

Add the trace context of the hop from the host to the sidecar. `createSidecarClient` and
`createSidecar` have a `telemetry` option: with `otelTelemetry()` of the new entry
`@veneer-ts/ssr/otel`, the client sends the W3C headers `traceparent` and `tracestate` of the
active OpenTelemetry context, and the sidecar runs each render, island and function call in one
span (`veneer.render`, `veneer.island`, `veneer.function`), a child of the span of the host.
`@opentelemetry/api` is an optional peer dependency. The `veneer-sidecar` CLI uses it when the
app has it.
