import { describe, expect, it } from 'vitest'
import { NextRequest } from 'next/server'
import { pageHtml, type Render } from '@veneer-ts/ssr'
import {
  ANSWER_CASE,
  hostPage,
  hostSuite,
  ISLAND_PROPS,
  PAGE_PROPS,
} from '../../ssr/tests/host/suite'
import { createVeneer } from '@veneer-ts/next'
import { functionSuite } from '../../ssr/tests/functions/suite'

/** The second argument of a route handler of Next.js 15 and later. */
interface RouteContext<P> {
  params: Promise<P>
}
type Handler = (
  request: NextRequest,
  context: RouteContext<Record<string, string>>,
) => Promise<Response>

// The host app of the suite as the route handlers of an App Router app:
//
// - app/islands/[name]/route.ts: the island
// - app/form/route.ts: the page with the status 422
// - app/[[...path]]/route.ts: each other page
//
// The test routes each request as Next.js does, with a NextRequest. Next.js answers 500 when a
// route handler throws: here the test writes the error into the body.
hostSuite('Next.js', async options => {
  const veneer = createVeneer(options)
  const island: Handler = async (request, { params }) => {
    const { name } = await params
    const markup = await veneer.island(name!, ISLAND_PROPS, { headers: request.headers })
    return new Response(`<section>${markup}</section>`, {
      headers: { 'content-type': 'text/html; charset=utf-8' },
    })
  }
  const form: Handler = request => veneer.render(request, PAGE_PROPS, { status: 422 })
  const page: Handler = request => {
    const { props, status } = hostPage(request.headers.get(ANSWER_CASE), PAGE_PROPS)
    return veneer.render(request, props, { status })
  }

  const send = async (url: string, headers: Record<string, string>) => {
    const request = new NextRequest(url, { headers })
    const name = /^\/islands\/([^/]+)$/.exec(request.nextUrl.pathname)?.[1]
    const [handler, params]: [Handler, Record<string, string>] = name
      ? [island, { name: decodeURIComponent(name) }]
      : request.nextUrl.pathname === '/form'
        ? [form, {}]
        : [page, {}]
    let response: Response
    try {
      response = await handler(request, { params: Promise.resolve(params) })
    } catch (error) {
      const { name: type, message } = error as Error
      response = new Response(`caught ${type}: ${message}`, { status: 500 })
    }
    return {
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: await response.text(),
    }
  }
  return {
    get: (path, headers) => send(`http://next.test${path}`, headers),
    getHttps: (path, headers) => send(`https://next.test${path}`, headers),
    close: async () => {},
  }
})

const hello: Render = async request => ({
  status: 200,
  head: '<title>Hi</title>',
  body: `<p>${String(request.props['id'])}</p>`,
  headers: {},
  state: { url: request.url, props: request.props },
})

describe('createVeneer (Next.js)', () => {
  it('gives the request and the params of the route to the props of page()', async () => {
    const veneer = createVeneer({ render: hello })
    // The type of a route handler in app/posts/[id]/route.ts.
    const GET: (request: NextRequest, context: RouteContext<{ id: string }>) => Promise<Response> =
      veneer.page(async (request: NextRequest, { params }: RouteContext<{ id: string }>) => ({
        id: (await params).id,
        tab: request.nextUrl.searchParams.get('tab'),
      }))
    const response = await GET(new NextRequest('http://next.test/posts/7?tab=x'), {
      params: Promise.resolve({ id: '7' }),
    })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(await response.text()).toBe(
      pageHtml({
        head: '<title>Hi</title>',
        body: '<p>7</p>',
        state: { url: '/posts/7?tab=x', props: { id: '7', tab: 'x' } },
      }),
    )
  })

  it('works with a plain Web Request, with no Next.js API', async () => {
    const veneer = createVeneer({ render: hello })
    const response = await veneer.render(new Request('http://localhost/a?b=c'), { id: 1 })
    expect(await response.text()).toContain('<body><p>1</p>')
    expect(await veneer.page()(new Request('http://localhost/'), {})).toBeInstanceOf(Response)
  })

  it('gives empty props to the island when the host gives no headers', async () => {
    const seen: unknown[] = []
    const veneer = createVeneer({
      render: hello,
      renderIsland: async request => {
        seen.push(request)
        return { status: 200, html: '<div></div>' }
      },
    })
    expect(await veneer.island('PostCard')).toBe('<div></div>')
    expect(seen).toEqual([{ name: 'PostCard', props: {}, headers: {} }])
  })
})

// The server functions: app/%5Fveneer/fn/[name]/route.ts exports `POST = veneer.functions`. The
// test calls it as Next.js does, with a NextRequest and the params of the route.
functionSuite('Next.js', async ({ functions, logger, allowedOrigins }) => {
  const veneer = createVeneer({
    render: () => Promise.reject(new Error('no page in this app')),
    functions,
    logger,
    allowedOrigins,
    context: request => ({ user: request.headers.get('x-user') }),
  })
  const POST = veneer.functions
  return {
    async post(url, headers, body) {
      const request = new NextRequest(url, { method: 'POST', headers, body })
      const name = request.nextUrl.pathname.slice('/_veneer/fn/'.length)
      const response = await POST(request, { params: Promise.resolve({ name }) })
      return {
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: await response.text(),
      }
    },
    close: async () => {},
  }
})

describe('veneer.functions (Next.js)', () => {
  it('needs the functions option', async () => {
    const veneer = createVeneer({ render: () => Promise.reject(new Error('no')) })
    await expect(
      veneer.functions(new Request('http://app.test/'), { params: Promise.resolve({ name: 'x' }) }),
    ).rejects.toThrow('give the functions option to createVeneer')
  })
})
