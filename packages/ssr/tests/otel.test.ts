// The trace context of the hop from the host to the sidecar (W3C Trace Context,
// https://www.w3.org/TR/trace-context/). The client writes `traceparent` and `tracestate` from
// the active OpenTelemetry context, and the sidecar runs each render, island and function in one
// span that is a child of that context. The tests record the spans in memory with the SDK. The
// packages use only `@opentelemetry/api`, so with no provider each call does nothing.
import { afterEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import {
  context,
  propagation,
  SpanKind,
  SpanStatusCode,
  trace,
  TraceFlags,
  type Context,
} from '@opentelemetry/api'
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks'
import { TraceState, W3CTraceContextPropagator } from '@opentelemetry/core'
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base'
import {
  createSidecar,
  createSidecarClient,
  serverFunction,
  type Render,
  type RenderIsland,
  type SidecarOptions,
  type Telemetry,
} from '@veneer-ts/ssr'
import { otelTelemetry, TRACER_NAME } from '@veneer-ts/ssr/otel'

interface TraceCase {
  name: string
  span: { traceId: string; spanId: string; sampled: boolean; tracestate: string } | null
  headers: Record<string, string>
}

/** The shared cases: the client of each host adapter sends the same headers. */
const CASES = JSON.parse(
  readFileSync(new URL('./fixtures/trace-context.json', import.meta.url), 'utf8'),
) as TraceCase[]

const TOKEN = 'a-token-of-the-sidecar-0123456789abcdef'
const PARENT = '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01'

const page = {
  status: 200,
  head: '',
  body: '<p>a</p>',
  headers: {},
  state: { url: '/a', props: {} },
}

/** Registers the W3C propagator and a context manager, and a provider that records each span. */
function record(): InMemorySpanExporter {
  const exporter = new InMemorySpanExporter()
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable())
  propagation.setGlobalPropagator(new W3CTraceContextPropagator())
  trace.setGlobalTracerProvider(
    new BasicTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] }),
  )
  return exporter
}

let server: Server | undefined
afterEach(async () => {
  trace.disable()
  propagation.disable()
  context.disable()
  await new Promise<void>(done => (server ? server.close(() => done()) : done()))
  server = undefined
})

/** The context with the span of the case as the active span. */
function contextOf(span: NonNullable<TraceCase['span']>): Context {
  return trace.setSpanContext(context.active(), {
    traceId: span.traceId,
    spanId: span.spanId,
    traceFlags: span.sampled ? TraceFlags.SAMPLED : TraceFlags.NONE,
    ...(span.tracestate ? { traceState: new TraceState(span.tracestate) } : {}),
  })
}

/** A fetch that keeps the headers of each request, with each name in lower case. */
function fakeFetch(): { fetch: typeof globalThis.fetch; seen: Record<string, string>[] } {
  const seen: Record<string, string>[] = []
  const fetch: typeof globalThis.fetch = async (_input, init) => {
    seen.push(Object.fromEntries(new Headers(init?.headers).entries()))
    return Response.json(page)
  }
  return { fetch, seen }
}

const TRACE_HEADERS = ['traceparent', 'tracestate']
const traceHeaders = (headers: Record<string, string>) =>
  Object.fromEntries(Object.entries(headers).filter(([name]) => TRACE_HEADERS.includes(name)))

describe('createSidecarClient with otelTelemetry()', () => {
  it.each(CASES)('sends the trace headers of $name', async ({ span, headers }) => {
    record()
    const { fetch, seen } = fakeFetch()
    const client = createSidecarClient({ fetch, token: TOKEN, telemetry: otelTelemetry() })
    const send = async () => {
      await client.render({ url: '/a', headers: {}, props: {} })
      await client.renderIsland({ name: 'Card', props: {}, headers: {} }).catch(() => undefined)
    }
    await (span ? context.with(contextOf(span), send) : send())
    expect(seen).toHaveLength(2)
    for (const sent of seen) {
      expect(traceHeaders(sent)).toEqual(headers)
      expect(sent['authorization']).toBe(`Bearer ${TOKEN}`)
      expect(sent['content-type']).toBe('application/json')
    }
  })

  it('sends no trace header without the telemetry option', async () => {
    record()
    const { fetch, seen } = fakeFetch()
    const { render } = createSidecarClient({ fetch })
    await context.with(contextOf(CASES[0]!.span!), () =>
      render({ url: '/a', headers: {}, props: {} }),
    )
    expect(seen).toEqual([{ 'content-type': 'application/json', accept: 'application/json' }])
  })

  it('sends no trace header and does not throw when OpenTelemetry has no provider', async () => {
    const { fetch, seen } = fakeFetch()
    const { render } = createSidecarClient({ fetch, telemetry: otelTelemetry() })
    expect(await render({ url: '/a', headers: {}, props: {} })).toEqual(page)
    expect(seen).toEqual([{ 'content-type': 'application/json', accept: 'application/json' }])
  })

  it('takes only the trace headers from the telemetry, so it cannot replace the token', async () => {
    const telemetry: Telemetry = {
      inject(carrier) {
        Object.assign(carrier, {
          traceparent: PARENT,
          authorization: 'Bearer other',
          baggage: 'a=b',
        })
      },
      serverSpan: (_name, _carrier, run) => run({ setAttribute: () => undefined }),
    }
    const { fetch, seen } = fakeFetch()
    const { render } = createSidecarClient({ fetch, token: TOKEN, telemetry })
    await render({ url: '/a', headers: {}, props: {} })
    expect(seen).toEqual([
      {
        traceparent: PARENT,
        authorization: `Bearer ${TOKEN}`,
        'content-type': 'application/json',
        accept: 'application/json',
      },
    ])
  })
})

async function listen(options: SidecarOptions): Promise<string> {
  server = createSidecar(options)
  await new Promise<void>(done => server!.listen(0, '127.0.0.1', done))
  return `http://127.0.0.1:${(server!.address() as AddressInfo).port}`
}

/** The active span of each render, island and function of the sidecar. */
const active: (string | undefined)[] = []
const sawSpan = () => active.push(trace.getActiveSpan()?.spanContext().spanId)

const render: Render = async request => {
  sawSpan()
  if (request.url.startsWith('/broken')) throw new Error('secret detail')
  return { ...page, state: { url: request.url, props: request.props } }
}
const renderIsland: RenderIsland = async () => {
  sawSpan()
  return { status: 200, html: '<p>secret html</p>' }
}
const functions = {
  addComment: serverFunction({
    args: z.object({ body: z.string() }),
    result: z.string(),
    run: () => {
      sawSpan()
      return 'secret value'
    },
  }),
}

const post = (base: string, path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}`, ...headers },
    body: JSON.stringify(body),
  })

describe('createSidecar with otelTelemetry()', () => {
  const options = (): SidecarOptions => ({
    render,
    renderIsland,
    functions,
    token: TOKEN,
    onError: () => undefined,
    telemetry: otelTelemetry(),
  })

  it('has the name of the package as the name of the tracer', () => {
    expect(TRACER_NAME).toBe('@veneer-ts/ssr')
  })

  it.each([
    {
      path: '/render',
      body: { url: '/posts/3?token=secret#part', props: { secret: 'prop' } },
      name: 'veneer.render',
      attributes: { 'url.path': '/posts/3' },
    },
    {
      path: '/island',
      body: { name: 'Card', props: { secret: 'prop' } },
      name: 'veneer.island',
      attributes: { 'veneer.island.name': 'Card' },
    },
    {
      path: '/function',
      body: { name: 'add-comment', args: { body: 'secret arg' }, context: { user: 'secret' } },
      name: 'veneer.function',
      attributes: { 'veneer.function.name': 'add-comment' },
    },
  ])('runs $path in the span $name, a child of the span of the host', async entry => {
    const exporter = record()
    active.length = 0
    const base = await listen(options())
    const response = await post(base, entry.path, entry.body, {
      traceparent: PARENT,
      tracestate: 'congo=t61rcWkgMzE',
    })
    expect(response.status).toBe(200)
    const spans = exporter.getFinishedSpans()
    expect(spans).toHaveLength(1)
    const span = spans[0]!
    expect(span.name).toBe(entry.name)
    expect(span.kind).toBe(SpanKind.SERVER)
    expect(span.instrumentationScope.name).toBe(TRACER_NAME)
    expect(span.spanContext().traceId).toBe('0af7651916cd43dd8448eb211c80319c')
    expect(span.parentSpanContext?.spanId).toBe('b7ad6b7169203331')
    expect(span.spanContext().traceState?.serialize()).toBe('congo=t61rcWkgMzE')
    expect(span.status.code).toBe(SpanStatusCode.UNSET)
    // No props, no args, no context, no HTML and no query string.
    expect(span.attributes).toEqual({
      'http.request.method': 'POST',
      'http.route': entry.path,
      'http.response.status_code': 200,
      ...entry.attributes,
    })
    expect(span.events).toEqual([])
    expect(JSON.stringify(span.attributes)).not.toContain('secret')
    // The renderer runs in the span: a span that the app starts is its child.
    expect(active).toEqual([span.spanContext().spanId])
  })

  it('starts a new trace for a request with no trace header', async () => {
    const exporter = record()
    const base = await listen(options())
    expect((await post(base, '/render', { url: '/a' })).status).toBe(200)
    const [span] = exporter.getFinishedSpans()
    expect(span!.name).toBe('veneer.render')
    expect(span!.parentSpanContext).toBeUndefined()
  })

  it('marks the span of a failed render as an error, with no message', async () => {
    const exporter = record()
    const base = await listen(options())
    expect((await post(base, '/render', { url: '/broken' })).status).toBe(500)
    const [span] = exporter.getFinishedSpans()
    expect(span!.status).toEqual({ code: SpanStatusCode.ERROR })
    expect(span!.attributes).toEqual({
      'http.request.method': 'POST',
      'http.route': '/render',
      'http.response.status_code': 500,
      'error.type': '500',
      'url.path': '/broken',
    })
    expect(span!.events).toEqual([])
  })

  it('records the status of a refused request, and it is not an error of the server', async () => {
    const exporter = record()
    const base = await listen(options())
    expect((await post(base, '/island', { name: '<x>' })).status).toBe(400)
    const [span] = exporter.getFinishedSpans()
    expect(span!.status.code).toBe(SpanStatusCode.UNSET)
    expect(span!.attributes).toEqual({
      'http.request.method': 'POST',
      'http.route': '/island',
      'http.response.status_code': 400,
    })
  })

  it('makes no span for /health, a bad token, an unknown path and a bad method', async () => {
    const exporter = record()
    const base = await listen(options())
    expect((await fetch(`${base}/health`)).status).toBe(200)
    expect((await post(base, '/render', {}, { authorization: 'Bearer bad' })).status).toBe(401)
    expect((await post(base, '/other', {})).status).toBe(404)
    const get = await fetch(`${base}/render`, { headers: { authorization: `Bearer ${TOKEN}` } })
    expect(get.status).toBe(405)
    expect(exporter.getFinishedSpans()).toEqual([])
  })

  it('gives the telemetry the trace headers only: not the token', async () => {
    const carriers: Record<string, string>[] = []
    const telemetry: Telemetry = {
      inject: () => undefined,
      serverSpan: (_name, carrier, run) => {
        carriers.push(carrier)
        return run({ setAttribute: () => undefined })
      },
    }
    const base = await listen({ ...options(), telemetry })
    await post(base, '/render', { url: '/a' }, { traceparent: PARENT, baggage: 'a=b' })
    expect(carriers).toEqual([{ traceparent: PARENT }])
  })

  it('answers as before when OpenTelemetry has no provider', async () => {
    active.length = 0
    const base = await listen(options())
    const response = await post(
      base,
      '/render',
      { url: '/a', props: { n: 1 } },
      { traceparent: PARENT },
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ...page, state: { url: '/a', props: { n: 1 } } })
    expect((await post(base, '/render', { url: '/broken' })).status).toBe(500)
    expect(active).toEqual([undefined, undefined])
  })

  it('makes no span without the telemetry option', async () => {
    const exporter = record()
    const base = await listen({ render, token: TOKEN })
    expect((await post(base, '/render', { url: '/a' }, { traceparent: PARENT })).status).toBe(200)
    expect(exporter.getFinishedSpans()).toEqual([])
  })

  it('joins the trace of the host through the client', async () => {
    const exporter = record()
    const base = await listen(options())
    const client = createSidecarClient({ url: base, token: TOKEN, telemetry: otelTelemetry() })
    const tracer = trace.getTracer('host')
    const host = await tracer.startActiveSpan('GET /posts/:id', async span => {
      await client.render({ url: '/posts/3', headers: {}, props: {} })
      await client.renderIsland({ name: 'Card', props: {}, headers: {} })
      span.end()
      return span.spanContext()
    })
    const spans = exporter.getFinishedSpans()
    expect(spans.map(span => span.name)).toEqual([
      'veneer.render',
      'veneer.island',
      'GET /posts/:id',
    ])
    for (const span of spans.slice(0, 2)) {
      expect(span.spanContext().traceId).toBe(host.traceId)
      expect(span.parentSpanContext?.spanId).toBe(host.spanId)
    }
  })
})
