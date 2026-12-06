import { describe, expect, it } from 'vitest'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import express, { type ErrorRequestHandler } from 'express'
import { hostSuite, ISLAND_PROPS, PAGE_PROPS, type HostApp } from '../../ssr/tests/host/suite'
import { RenderRefusedError } from '@veneer-ts/ssr'
import { createVeneer, type ExpressVeneer } from '@veneer-ts/express'

/** The host app of the suite on a real Express server on port 0. Fetch sends the requests. */
async function start(veneer: ExpressVeneer): Promise<HostApp & { url: string }> {
  const app = express()
  app.get('/islands/:name', async (req, res) => {
    const island = await veneer.island(req, req.params.name, ISLAND_PROPS)
    res.type('html').send(`<section>${island}</section>`)
  })
  app.get('/form', async (req, res) => {
    await veneer.render(req, res, PAGE_PROPS, { status: 422 })
  })
  app.get('/{*path}', async (req, res) => {
    await veneer.render(req, res, PAGE_PROPS)
  })
  const caught: ErrorRequestHandler = (error: Error, _req, res, _next) => {
    res.status(500).type('text').send(`caught ${error.name}: ${error.message}`)
  }
  app.use(caught)

  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return {
    url,
    async get(path, headers) {
      const response = await fetch(`${url}${path}`, { headers, redirect: 'manual' })
      return {
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: await response.text(),
      }
    },
    close: () =>
      new Promise<void>(done => {
        server.closeAllConnections()
        server.close(() => done())
      }),
  }
}

hostSuite('Express', async options => start(createVeneer(options)))

describe('createVeneer (Express)', () => {
  it('answers a HEAD request with the headers of the page and no body', async () => {
    const render = async () => ({
      status: 200,
      head: '',
      body: '<p>Hi</p>',
      headers: {},
      state: { url: '/', props: {} },
    })
    const app = await start(createVeneer({ render }))
    try {
      const response = await fetch(`${app.url}/`, { method: 'HEAD' })
      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
      expect(await response.text()).toBe('')
    } finally {
      await app.close()
    }
  })

  it('answers 500 for a 4xx of the sidecar with the default error handler of Express', async () => {
    const veneer = createVeneer({
      render: () => Promise.reject(new RenderRefusedError('the URL is not a path', 400)),
    })
    const app = express()
    app.get('/', async (req, res) => {
      await veneer.render(req, res)
    })
    const server = app.listen(0, '127.0.0.1')
    await once(server, 'listening')
    try {
      const { port } = server.address() as AddressInfo
      expect((await fetch(`http://127.0.0.1:${port}/`)).status).toBe(500)
    } finally {
      server.closeAllConnections()
      server.close()
    }
  })
})
