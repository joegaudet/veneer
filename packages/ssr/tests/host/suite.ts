// The shared tests of the Node host adapters. Each adapter mounts a small app of its framework
// with the routes below, and sends the requests with the test tool of its framework. The suite
// renders the Ember app of `app.ts` two times: in the same process (`createEmberRenderer`), and
// through a sidecar in the same process (`createSidecar` and `createSidecarClient`). Then it
// tests the fallback and the errors with a sidecar that does not run. At the end, it renders
// the blog app of `../fixtures/blog-app.mjs` with the built `veneer-sidecar` CLI in a process of
// its own, as the e2e tests of Rails and Django do.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import {
  createSidecar,
  createSidecarClient,
  fallbackPageHtml,
  islandMarkup,
  pageHtml,
  RenderRefusedError,
  type IslandRequest,
  type Render,
  type RenderIsland,
  type RenderRequest,
  type VeneerHostOptions,
} from '@veneer-ts/ssr'
import { createEmberRenderer, createIslandRenderer } from '@veneer-ts/ssr/ember'
import { createHostApp, PostCard } from './app'
import { propsSuite } from './props-suite'

export { ANSWER_CASE, hostPage } from './props-suite'

/** The answer of the app of the adapter. */
export interface HostResponse {
  status: number
  /** The headers of the answer, with each name in lower case. */
  headers: Record<string, string>
  body: string
}

/** The app of the adapter, mounted with the options of the suite. */
export interface HostApp {
  /** Sends `GET path` with the headers, with the test tool of the framework. */
  get(path: string, headers: Record<string, string>): Promise<HostResponse>
  /**
   * Sends `GET path` as an HTTPS request: an `https:` URL, or `X-Forwarded-Proto: https` to an app
   * that trusts the proxy. The props suite needs it.
   */
  getHttps?(path: string, headers: Record<string, string>): Promise<HostResponse>
  /** Stops the app. */
  close(): Promise<void>
}

/**
 * Mounts an app of the framework with the adapter and the options. The app has these routes:
 *
 * - `GET /islands/:name`: 200 with `<section>ISLAND</section>`, where ISLAND is the island
 *   `name` with `ISLAND_PROPS`, from the island helper of the adapter.
 * - `GET /form`: the page with `PAGE_PROPS` and the status 422 of the host.
 * - each other `GET`: the page with the props and the status of
 *   `hostPage(<the header ANSWER_CASE>, PAGE_PROPS)`: `PAGE_PROPS`, or a case of
 *   `props-answers.json`.
 * - the error path of the framework: 500 with the text `caught NAME: MESSAGE` of the error.
 */
export type MountHost = (options: VeneerHostOptions) => Promise<HostApp>

/** The props of each page of the host app. */
export const PAGE_PROPS = { post: { title: 'From the host', tags: ['a', 'b'] } }
/** The props of each island of the host app. */
export const ISLAND_PROPS = { post: { title: 'Card & co', tags: ['x'] } }

/** The body that the Ember app renders for `/posts/:id` with `PAGE_PROPS`. */
const postBody = (lang: string) =>
  '<main><article><h1>From the host</h1><ul class="tags"><li>a</li><li>b</li></ul>' +
  `<p class="lang">${lang}</p></article></main>`
/** The markup of the island `PostCard` with `ISLAND_PROPS`. */
const card = islandMarkup({
  name: 'PostCard',
  props: ISLAND_PROPS,
  body: '<article class="post-card"><h2>Card &amp; co</h2><ul class="tags"><li>x</li></ul></article>',
})

const html = 'text/html; charset=utf-8'
// Each request sends `accept-language`: a Fetch client adds `accept-language: *` when a request
// has none, and a test tool with no network does not.
const english = { 'accept-language': 'en' }

/** A URL where no server listens: the connection is refused, as when the sidecar is down. */
async function closedUrl(): Promise<string> {
  const server = createServer()
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  const { port } = server.address() as AddressInfo
  await new Promise<void>(done => server.close(() => done()))
  return `http://127.0.0.1:${port}`
}

// The CLI test runs the build (`pnpm build` runs before the unit tests in `pnpm gate`).
const cli = fileURLToPath(new URL('../../dist/cli.js', import.meta.url))
const blogApp = fileURLToPath(new URL('../fixtures/blog-app.mjs', import.meta.url))

/** Starts `veneer-sidecar blog-app.mjs --port 0`, and gives its URL when it listens. */
function startCli(): { child: ChildProcess; url: Promise<string> } {
  if (!existsSync(cli)) throw new Error(`${cli} is missing: run pnpm build first`)
  const child = spawn(process.execPath, [cli, blogApp, '--port', '0'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const url = new Promise<string>((resolve, reject) => {
    let out = ''
    child.stdout!.on('data', (chunk: Buffer) => {
      out += chunk.toString()
      const match = /listening on (http:\/\/\S+)/.exec(out)
      if (match) resolve(match[1]!)
    })
    child.stderr!.on('data', (chunk: Buffer) => (out += chunk.toString()))
    child.on('exit', code => reject(new Error(`exit ${code}: ${out}`)))
  })
  return { child, url }
}

function warnings() {
  const messages: string[] = []
  return { messages, logger: { warn: (message: string) => void messages.push(message) } }
}

/** The Ember renderers of `app.ts`. They keep each request, and add a header to each page. */
function emberRenderers() {
  const pages: RenderRequest[] = []
  const islands: IslandRequest[] = []
  const ember = createEmberRenderer({ app: createHostApp })
  const emberIsland = createIslandRenderer({ islands: { PostCard }, app: createHostApp })
  const render: Render = async request => {
    pages.push(request)
    const result = await ember(request)
    return { ...result, headers: { ...result.headers, 'x-rendered-by': 'veneer' } }
  }
  const renderIsland: RenderIsland = async request => {
    islands.push(request)
    return emberIsland(request)
  }
  return { render, renderIsland, pages, islands }
}

interface Mode {
  name: string
  /** The renderers that the adapter gets. */
  start(): Promise<{ render: Render; renderIsland: RenderIsland }>
  stop(): Promise<void>
  /** The error of an unknown island. */
  unknownIsland: string
}

export function hostSuite(framework: string, mount: MountHost): void {
  const apps: HostApp[] = []
  const open = async (options: VeneerHostOptions) => {
    const app = await mount(options)
    apps.push(app)
    return app
  }
  afterEach(async () => {
    await Promise.all(apps.splice(0).map(app => app.close()))
  })

  const ember = emberRenderers()
  let sidecar: Server | undefined
  const modes: Mode[] = [
    {
      name: 'an Ember renderer in the same process',
      start: async () => ember,
      stop: async () => {},
      unknownIsland: 'caught IslandNotFoundError: no island Nope',
    },
    {
      name: 'a sidecar client',
      start: async () => {
        sidecar = createSidecar({ ...ember, onError: () => {} })
        await new Promise<void>(done => sidecar!.listen(0, '127.0.0.1', done))
        const { port } = sidecar.address() as AddressInfo
        return createSidecarClient({ url: `http://127.0.0.1:${port}`, timeout: 10_000 })
      },
      stop: () =>
        new Promise<void>(done => {
          if (!sidecar) return done()
          sidecar.closeAllConnections()
          sidecar.close(() => done())
        }),
      unknownIsland: 'caught RenderRefusedError: no island Nope',
    },
  ]

  for (const mode of modes) {
    describe(`${framework}, with ${mode.name}`, () => {
      let renderers: { render: Render; renderIsland: RenderIsland }
      beforeAll(async () => {
        renderers = await mode.start()
      })
      afterAll(() => mode.stop())

      it('renders a route of the Ember app in the full document', async () => {
        const options = { assets: { scripts: ['/assets/app.js'] }, lang: 'en' }
        const app = await open({ ...renderers, ...options })
        const response = await app.get('/posts/1?tab=comments', { 'accept-language': 'fr-CA' })
        expect(response.status).toBe(200)
        expect(response.headers['content-type']).toBe(html)
        expect(response.headers['x-rendered-by']).toBe('veneer')
        expect(response.body).toBe(
          pageHtml(
            {
              head: '<title>From the host</title>',
              body: postBody('fr-CA'),
              state: { url: '/posts/1?tab=comments', props: PAGE_PROPS },
            },
            options,
          ),
        )
      })

      it('sends the path, the query, the props and the accept-language header only', async () => {
        const app = await open(renderers)
        await app.get('/posts/2?tab=x', {
          'accept-language': 'de',
          cookie: 'session=secret',
          authorization: 'Bearer secret',
        })
        expect(ember.pages.at(-1)).toEqual({
          url: '/posts/2?tab=x',
          headers: { 'accept-language': 'de' },
          props: PAGE_PROPS,
        })
      })

      it('sends the headers of forwardHeaders', async () => {
        const app = await open({ ...renderers, forwardHeaders: ['x-request-id'] })
        await app.get('/posts/3', { ...english, 'x-request-id': 'abc' })
        expect(ember.pages.at(-1)!.headers).toEqual({ 'x-request-id': 'abc' })
      })

      it('answers with the status that a route of the app sets', async () => {
        const app = await open(renderers)
        const response = await app.get('/no/such/page', english)
        expect(response.status).toBe(404)
        expect(response.body).toContain('<body><main><h1>Not found</h1></main><script')
      })

      it('answers 404 for a URL that is not a path on this site, with no render and no props answer', async () => {
        const app = await open(renderers)
        const before = ember.pages.length
        for (const accept of ['text/html', 'application/vnd.veneer.props+json']) {
          const response = await app.get('//evil.example/posts/1', { ...english, accept })
          expect([response.status, response.body]).toEqual([404, 'Not Found'])
          expect(response.headers['content-type']).toBe('text/plain; charset=utf-8')
        }
        expect(ember.pages).toHaveLength(before)
      })

      it('answers with the status of the host', async () => {
        const app = await open(renderers)
        const response = await app.get('/form', english)
        expect(response.status).toBe(422)
        expect(response.body).toContain('<body><main><h1>The form</h1></main><script')
      })

      it('redirects with the status and the location of a redirect of the app', async () => {
        const app = await open(renderers)
        const response = await app.get('/p/9', english)
        expect(response.status).toBe(302)
        expect(response.headers['location']).toBe('/posts/9')
        expect(response.headers['x-rendered-by']).toBe('veneer')
      })

      it('writes an island of the app into a page of the host', async () => {
        const app = await open(renderers)
        const response = await app.get('/islands/PostCard', {
          'accept-language': 'en-GB',
          cookie: 'session=secret',
        })
        expect(response.status).toBe(200)
        expect(response.body).toBe(`<section>${card}</section>`)
        expect(ember.islands.at(-1)).toEqual({
          name: 'PostCard',
          props: ISLAND_PROPS,
          headers: { 'accept-language': 'en-GB' },
        })
      })

      it('gives an unknown island to the error path of the framework', async () => {
        const app = await open(renderers)
        const response = await app.get('/islands/Nope', english)
        expect(response.status).toBe(500)
        expect(response.body).toBe(mode.unknownIsland)
      })
    })
  }

  propsSuite(framework, open, PAGE_PROPS)

  describe(`${framework}, with an error in a route template`, () => {
    afterAll(() => modes[1]!.stop())

    it('gives the error of an Ember renderer in the same process to the error path', async () => {
      const app = await open(await modes[0]!.start())
      const response = await app.get('/broken', english)
      expect(response.status).toBe(500)
      expect(response.body).toBe('caught Error: the render failed')
    })

    it('falls back when the sidecar answers 500 for it', async () => {
      const { messages, logger } = warnings()
      const app = await open({ ...(await modes[1]!.start()), logger })
      const response = await app.get('/broken', english)
      expect(response.status).toBe(200)
      expect(response.body).toBe(fallbackPageHtml({ url: '/broken', props: PAGE_PROPS }))
      expect(messages).toEqual([
        'veneer: the renderer is not available (the sidecar answered 500: the render failed). ' +
          'The page /broken renders in the browser only.',
      ])
    })
  })

  describe(`${framework}, when the sidecar does not run`, () => {
    let down: { render: Render; renderIsland: RenderIsland }
    let url: string
    beforeAll(async () => {
      url = await closedUrl()
      down = createSidecarClient({ url })
    })

    it('sends the page for the browser only, and logs a warning', async () => {
      const { messages, logger } = warnings()
      const options = { assets: { scripts: ['/assets/app.js'] }, rootId: 'veneer-root' }
      const app = await open({ ...down, logger, ...options })
      const response = await app.get('/posts/1', english)
      expect(response.status).toBe(200)
      expect(response.headers['content-type']).toBe(html)
      expect(response.body).toBe(fallbackPageHtml({ url: '/posts/1', props: PAGE_PROPS }, options))
      expect(messages).toHaveLength(1)
      expect(messages[0]).toMatch(
        new RegExp(
          `^veneer: the renderer is not available \\(the sidecar at ${url} is not available: .*\\)\\. ` +
            'The page /posts/1 renders in the browser only\\.$',
        ),
      )
    })

    it('keeps the status of the host in the page for the browser', async () => {
      const app = await open({ ...down, logger: warnings().logger })
      expect((await app.get('/form', english)).status).toBe(422)
    })

    it('writes the island with an empty body, and logs a warning', async () => {
      const { messages, logger } = warnings()
      const app = await open({ ...down, logger })
      const response = await app.get('/islands/PostCard', english)
      expect(response.status).toBe(200)
      expect(response.body).toBe(
        `<section>${islandMarkup({ name: 'PostCard', props: ISLAND_PROPS, body: '' })}</section>`,
      )
      expect(messages).toHaveLength(1)
      expect(messages[0]).toMatch(/The island PostCard renders in the browser only\.$/)
    })

    it('gives the error to the error path of the framework with fallback: false', async () => {
      const { messages, logger } = warnings()
      const app = await open({ ...down, fallback: false, logger })
      for (const path of ['/posts/1', '/islands/PostCard']) {
        const response = await app.get(path, english)
        expect(response.status).toBe(500)
        expect(response.body).toMatch(
          new RegExp(`^caught RendererUnavailableError: the sidecar at ${url} is not available`),
        )
      }
      expect(messages).toEqual([])
    })
  })

  describe(`${framework}, with the errors of the host`, () => {
    it('gives a 4xx of the sidecar to the error path of the framework', async () => {
      const refused: Render = async () => {
        throw new RenderRefusedError('url must be a path on this site, for example "/posts/1"', 400)
      }
      const app = await open({ render: refused })
      const response = await app.get('/posts/1', english)
      expect(response.status).toBe(500)
      expect(response.body).toBe(
        'caught RenderRefusedError: url must be a path on this site, for example "/posts/1"',
      )
    })

    it('refuses a redirect to a different host', async () => {
      const render: Render = async request => ({
        status: 302,
        head: '',
        body: '',
        headers: { location: 'https://evil.example/' },
        state: { url: request.url, props: request.props },
      })
      const app = await open({ render })
      const response = await app.get('/posts/1', english)
      expect(response.status).toBe(500)
      expect(response.body).toBe(
        'caught UnsafeRedirectError: veneer: the renderer sent a redirect to a location that is ' +
          'not a path on this site: "https://evil.example/"',
      )
    })

    it('refuses a bad island name, and sends no request', async () => {
      const seen: IslandRequest[] = []
      const renderIsland: RenderIsland = async request => {
        seen.push(request)
        return { status: 200, html: '' }
      }
      const app = await open({ render: ember.render, renderIsland })
      const response = await app.get('/islands/1abc', english)
      expect(response.status).toBe(500)
      expect(response.body).toMatch(/^caught TypeError: island name "1abc" must match/)
      expect(seen).toEqual([])
    })
  })

  describe(`${framework}, with a sidecar that needs a token`, () => {
    const token = 'host-suite-token-0123456789abcdef'
    const wrong = 'a-wrong-host-token-0123456789abcdef'
    let server: Server | undefined
    let url: string
    beforeAll(async () => {
      server = createSidecar({ ...ember, token, onError: () => {} })
      await new Promise<void>(done => server!.listen(0, '127.0.0.1', done))
      url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    })
    afterAll(
      () =>
        new Promise<void>(done => {
          server!.closeAllConnections()
          server!.close(() => done())
        }),
    )

    it('renders a page and an island with the token of the client', async () => {
      const app = await open(createSidecarClient({ url, token, timeout: 10_000 }))
      const response = await app.get('/posts/1', english)
      expect(response.status).toBe(200)
      expect(response.body).toBe(
        pageHtml({
          head: '<title>From the host</title>',
          body: postBody('en'),
          state: { url: '/posts/1', props: PAGE_PROPS },
        }),
      )
      expect((await app.get('/islands/PostCard', english)).body).toBe(`<section>${card}</section>`)
    })

    it('gives the 401 of no token or a bad token to the error path, with no fallback', async () => {
      const { messages, logger } = warnings()
      for (const [client, cause] of [
        [createSidecarClient({ url }), 'the client has no token'],
        [createSidecarClient({ url, token: wrong }), 'the token of the client is incorrect'],
      ] as const) {
        const app = await open({ ...client, logger })
        for (const path of ['/posts/1', '/islands/PostCard']) {
          const response = await app.get(path, english)
          expect(response.status).toBe(500)
          expect(response.body).toBe(
            `caught RenderRefusedError: the sidecar answered 401: ${cause}. ` +
              'Give the client the token of the sidecar.',
          )
        }
      }
      expect(messages).toEqual([])
    })
  })

  describe(`${framework}, with the veneer-sidecar CLI and the blog app`, () => {
    let child: ChildProcess | undefined
    let sidecar: { render: Render; renderIsland: RenderIsland }
    beforeAll(async () => {
      const started = startCli()
      child = started.child
      sidecar = createSidecarClient({ url: await started.url, timeout: 10_000 })
    }, 20_000)
    afterAll(() => {
      child?.kill('SIGTERM')
    })

    it('renders a post of the blog app with the props of the host', async () => {
      const app = await open(sidecar)
      const response = await app.get('/posts/3', english)
      expect(response.status).toBe(200)
      expect(response.body).toBe(
        pageHtml({
          head: '',
          body:
            '<main><article><h1>From the host</h1><ul class="tags"><li>a</li><li>b</li></ul>' +
            '</article></main>',
          state: { url: '/posts/3', props: PAGE_PROPS },
        }),
      )
    })

    it('answers 404 for a URL that no route of the blog app has', async () => {
      const app = await open(sidecar)
      const response = await app.get('/nothing/here', english)
      expect(response.status).toBe(404)
      expect(response.body).toBe(
        pageHtml({ head: '', body: '', state: { url: '/nothing/here', props: PAGE_PROPS } }),
      )
    })

    it('writes the PostCard island, and gives an unknown island to the error path', async () => {
      const app = await open(sidecar)
      expect((await app.get('/islands/PostCard', english)).body).toBe(`<section>${card}</section>`)
      const unknown = await app.get('/islands/Nope', english)
      expect(unknown.status).toBe(500)
      expect(unknown.body).toBe('caught RenderRefusedError: no island Nope')
    })

    it('falls back when a route template of the blog app throws', async () => {
      const { messages, logger } = warnings()
      const app = await open({ ...sidecar, logger })
      const response = await app.get('/broken', english)
      expect(response.status).toBe(200)
      expect(response.body).toBe(fallbackPageHtml({ url: '/broken', props: PAGE_PROPS }))
      expect(messages).toHaveLength(1)
    })
  })
}
