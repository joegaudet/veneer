import { afterEach, describe, expect, it } from 'vitest'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { createSidecar, type Render } from '@veneer-ts/ssr'

let server: Server | undefined
afterEach(() => new Promise<void>(done => (server ? server.close(() => done()) : done())))

async function start(render: Render, maxBodyBytes?: number): Promise<string> {
  server = createSidecar(maxBodyBytes ? { render, maxBodyBytes } : { render })
  await new Promise<void>(done => server!.listen(0, '127.0.0.1', done))
  return `http://127.0.0.1:${(server!.address() as AddressInfo).port}`
}

const echo: Render = async request => ({
  status: 200,
  head: '<title>T</title>',
  body: `<p>${request.url}</p>`,
  headers: {},
  state: { url: request.url, props: request.props },
})

const post = (base: string, body: string) =>
  fetch(`${base}/render`, { method: 'POST', headers: { 'content-type': 'application/json' }, body })

describe('createSidecar', () => {
  it('renders a request that a host posts to /render', async () => {
    const base = await start(echo)
    const response = await post(base, JSON.stringify({ url: '/a', props: { n: 1 } }))
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8')
    expect(await response.json()).toEqual({
      status: 200,
      head: '<title>T</title>',
      body: '<p>/a</p>',
      headers: {},
      state: { url: '/a', props: { n: 1 } },
    })
  })

  it('answers 400 with the reason for a request that is not valid', async () => {
    const base = await start(echo)
    const bad = await post(base, JSON.stringify({ url: 'https://evil.example/' }))
    expect(bad.status).toBe(400)
    expect((await bad.json()).error).toMatch(/url must be a path/)
    const notJson = await post(base, '{nope')
    expect(notJson.status).toBe(400)
    expect((await notJson.json()).error).toBe('the body is not JSON')
  })

  it('answers 413 for a body over the limit', async () => {
    const base = await start(echo, 64)
    const response = await post(
      base,
      JSON.stringify({ url: '/', props: { text: 'x'.repeat(200) } }),
    )
    expect(response.status).toBe(413)
  })

  it('answers 500 when the render fails, and does not show the error', async () => {
    const errors: unknown[] = []
    server = createSidecar({
      render: async () => {
        throw new Error('secret detail')
      },
      onError: error => errors.push(error),
    })
    await new Promise<void>(done => server!.listen(0, '127.0.0.1', done))
    const base = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`
    const response = await post(base, JSON.stringify({ url: '/' }))
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'the render failed' })
    expect(errors).toHaveLength(1)
  })

  it('answers GET /health, and 404 for other paths', async () => {
    const base = await start(echo)
    expect(await (await fetch(`${base}/health`)).text()).toBe('ok')
    expect((await fetch(`${base}/other`)).status).toBe(404)
    expect((await fetch(`${base}/render`)).status).toBe(405)
  })
})
