import { describe, expect, it } from 'vitest'
import Fastify, { type FastifyServerOptions } from 'fastify'
import type { VeneerHostOptions } from '@veneer-ts/ssr'
import { createSidecarClient, fallbackPageHtml, RenderRefusedError } from '@veneer-ts/ssr'
import {
  ANSWER_CASE,
  hostPage,
  hostSuite,
  ISLAND_PROPS,
  PAGE_PROPS,
  type HostApp,
} from '../../ssr/tests/host/suite'
import { veneer, type VeneerOptions } from '@veneer-ts/fastify'
import { functionSuite } from '../../ssr/tests/functions/suite'

/** The host app of the suite on Fastify. `fastify.inject` sends the requests. */
async function start(
  options: VeneerHostOptions,
  server: FastifyServerOptions = {},
): Promise<HostApp> {
  // `request.protocol` reads X-Forwarded-Proto from a trusted proxy: `getHttps` uses it.
  const app = Fastify({ trustProxy: true, ...server })
  await app.register(veneer, options)
  app.get<{ Params: { name: string } }>('/islands/:name', async (request, reply) => {
    const island = await reply.veneerIsland(request.params.name, ISLAND_PROPS)
    return reply.type('text/html; charset=utf-8').send(`<section>${island}</section>`)
  })
  app.get('/form', (_request, reply) => reply.veneer(PAGE_PROPS, { status: 422 }))
  app.get('/*', (request, reply) => {
    const page = hostPage(String(request.headers[ANSWER_CASE] ?? ''), PAGE_PROPS)
    return reply.veneer(page.props, { status: page.status })
  })
  app.setErrorHandler((error: Error, _request, reply) =>
    reply.code(500).type('text/plain').send(`caught ${error.name}: ${error.message}`),
  )
  await app.ready()
  const get = async (url: string, headers: Record<string, string>) => {
    const response = await app.inject({ method: 'GET', url, headers })
    return {
      status: response.statusCode,
      headers: Object.fromEntries(
        Object.entries(response.headers).map(([name, value]) => [name, String(value)]),
      ),
      body: response.body,
    }
  }
  return {
    get,
    getHttps: (url, headers) => get(url, { ...headers, 'x-forwarded-proto': 'https' }),
    close: () => app.close(),
  }
}

hostSuite('Fastify', options => start(options))

/** A closed port: the sidecar does not run. */
async function down() {
  const probe = Fastify()
  const url = await probe.listen({ port: 0, host: '127.0.0.1' })
  await probe.close()
  return createSidecarClient({ url })
}

describe('veneer (Fastify plugin)', () => {
  it('logs the warning of a fallback with the logger of the request', async () => {
    const lines: string[] = []
    const stream = { write: (line: string) => void lines.push(line) }
    const app = await start(await down(), { logger: { level: 'warn', stream } })
    try {
      const response = await app.get('/posts/1', { 'accept-language': 'en' })
      expect(response.status).toBe(200)
      expect(response.body).toBe(fallbackPageHtml({ url: '/posts/1', props: PAGE_PROPS }))
      const warnings = lines.map(line => JSON.parse(line) as Record<string, unknown>)
      expect(warnings).toHaveLength(1)
      // pino: level 40 is "warn". The logger of the request adds the id of the request.
      expect(warnings[0]).toMatchObject({ level: 40, reqId: expect.any(String) })
      expect(warnings[0]!['msg']).toMatch(
        /^veneer: the renderer is not available .* The page \/posts\/1 renders in the browser only\.$/,
      )
    } finally {
      await app.close()
    }
  })

  it('decorates the reply of the app that registers it, as fastify-plugin does', async () => {
    const app = Fastify()
    await app.register(veneer, await down())
    app.get('/', (_request, reply) =>
      reply.send(`${typeof reply.veneer} ${typeof reply.veneerIsland}`),
    )
    expect((await app.inject('/')).body).toBe('function function')
    await app.close()
  })

  it('answers 500 for a 4xx of the sidecar with the default error handler of Fastify', async () => {
    const app = Fastify()
    await app.register(veneer, {
      render: () => Promise.reject(new RenderRefusedError('the URL is not a path', 400)),
    })
    app.get('/', (_request, reply) => reply.veneer())
    expect((await app.inject('/')).statusCode).toBe(500)
    await app.close()
  })
})

// The server functions: the `functions` option adds POST /_veneer/fn/:name. `fastify.inject`
// sends each case through the full request lifecycle, the body parsers included.
async function functionApp(options: VeneerOptions) {
  const app = Fastify()
  await app.register(veneer, options)
  app.post('/echo', async request => request.body)
  await app.ready()
  return app
}

functionSuite('Fastify', async ({ functions, logger, allowedOrigins }) => {
  const app = await functionApp({
    render: () => Promise.reject(new Error('no page in this app')),
    functions,
    logger,
    allowedOrigins,
    context: request => ({ user: request.headers['x-user'] }),
  })
  return {
    async post(url, headers, body) {
      const { pathname } = new URL(url)
      const response = await app.inject({
        method: 'POST',
        url: pathname,
        headers,
        payload: Buffer.from(body),
      })
      return {
        status: response.statusCode,
        headers: Object.fromEntries(
          Object.entries(response.headers).map(([name, value]) => [name, String(value)]),
        ),
        body: response.body,
      }
    },
    close: () => app.close(),
  }
})

describe('the functions option (Fastify)', () => {
  // Fastify parses the content type before a route runs, and refuses a bad one with its own 415.
  // The Origin check must come first, so a page of a different site gets 403.
  it.each(['application/json; charset', 'not a type', 'application/json;;', '/'])(
    'checks the Origin before a malformed content type (%j)',
    async contentType => {
      const app = await functionApp({
        render: () => Promise.reject(new Error('no')),
        functions: {},
      })
      try {
        const response = await app.inject({
          method: 'POST',
          url: '/_veneer/fn/nothing',
          headers: {
            host: 'app.test',
            origin: 'http://evil.test',
            'veneer-function': '1',
            'content-type': contentType,
          },
          payload: '{"args":{}}',
        })
        expect(response.statusCode).toBe(403)
        expect(response.body).toBe('{"ok":false,"error":{"kind":"forbidden"}}')
      } finally {
        await app.close()
      }
    },
  )

  it('leaves the body parsers of the other routes as they are', async () => {
    const app = await functionApp({ render: () => Promise.reject(new Error('no')), functions: {} })
    try {
      const response = await app.inject({ method: 'POST', url: '/echo', payload: { a: 1 } })
      expect(response.body).toBe('{"a":1}')
    } finally {
      await app.close()
    }
  })
})
