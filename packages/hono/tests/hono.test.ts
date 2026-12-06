import { describe, expect, it } from 'vitest'
import type { AddressInfo } from 'node:net'
import { Hono } from 'hono'
import { serve } from '@hono/node-server'
import { createSidecar, createSidecarClient, pageHtml, type Render } from '@veneer-ts/ssr'
import { hostSuite, ISLAND_PROPS, PAGE_PROPS } from '../../ssr/tests/host/suite'
import { createVeneer, type HonoVeneer } from '@veneer-ts/hono'

/** The host app of the suite on Hono. */
function hostApp(veneer: HonoVeneer): Hono {
  const app = new Hono()
  app.get('/islands/:name', async c =>
    c.html(`<section>${await veneer.island(c, c.req.param('name'), ISLAND_PROPS)}</section>`),
  )
  app.get('/form', c => veneer.render(c, PAGE_PROPS, { status: 422 }))
  app.get('*', c => veneer.render(c, PAGE_PROPS))
  app.onError((error, c) => c.text(`caught ${error.name}: ${error.message}`, 500))
  return app
}

// `app.request()` sends a Web Request to the app, with no network.
hostSuite('Hono', async options => {
  const app = hostApp(createVeneer(options))
  return {
    async get(path, headers) {
      const response = await app.request(path, { headers })
      return {
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: await response.text(),
      }
    },
    close: async () => {},
  }
})

const hello: Render = async request => ({
  status: 200,
  head: '<title>Hi</title>',
  body: '<p>Hi</p>',
  headers: { 'x-rendered-by': 'veneer' },
  state: { url: request.url, props: request.props },
})

describe('createVeneer (Hono)', () => {
  it('keeps the headers that the handler sets with c.header()', async () => {
    const veneer = createVeneer({ render: hello })
    const app = new Hono()
    app.get('/', c => {
      c.header('cache-control', 'no-store')
      return veneer.render(c)
    })
    const response = await app.request('/')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('x-rendered-by')).toBe('veneer')
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
  })

  it('answers a HEAD request with the headers of the page and no body', async () => {
    const app = hostApp(createVeneer({ render: hello }))
    const response = await app.request('/', { method: 'HEAD' })
    expect(response.status).toBe(200)
    expect(response.headers.get('x-rendered-by')).toBe('veneer')
    expect(await response.text()).toBe('')
  })

  it('renders through a sidecar on @hono/node-server', async () => {
    const sidecar = createSidecar({ render: hello })
    await new Promise<void>(done => sidecar.listen(0, '127.0.0.1', done))
    const client = createSidecarClient({
      url: `http://127.0.0.1:${(sidecar.address() as AddressInfo).port}`,
    })
    const app = hostApp(createVeneer({ render: client.render, lang: 'en' }))
    const { server, url } = await new Promise<{ server: ReturnType<typeof serve>; url: string }>(
      done => {
        const server = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, info =>
          done({ server, url: `http://127.0.0.1:${info.port}` }),
        )
      },
    )
    try {
      const response = await fetch(`${url}/posts/1?tab=x`, {
        headers: { 'accept-language': 'fr' },
      })
      expect(response.status).toBe(200)
      expect(await response.text()).toBe(
        pageHtml(
          {
            head: '<title>Hi</title>',
            body: '<p>Hi</p>',
            state: { url: '/posts/1?tab=x', props: PAGE_PROPS },
          },
          { lang: 'en' },
        ),
      )
    } finally {
      await new Promise<void>(done => server.close(() => done()))
      await new Promise<void>(done => sidecar.close(() => done()))
    }
  })
})
