// The token of the sidecar: `createSidecar({ token })`, and the loopback rule of the CLI
// (`isLoopbackHost`). The CLI tests (`cli.test.ts`) start the real `veneer-sidecar` with a token.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type * as NodeCrypto from 'node:crypto'
import { timingSafeEqual } from 'node:crypto'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import {
  createSidecar,
  islandMarkup,
  type IslandRequest,
  type Render,
  type RenderIsland,
  type RenderRequest,
  type SidecarOptions,
} from '@veneer-ts/ssr'
import { isLoopbackHost } from '../src/auth'

// The real `timingSafeEqual`, with a spy: the tests read the buffers that the sidecar compares.
vi.mock('node:crypto', async importOriginal => {
  const crypto = await importOriginal<typeof NodeCrypto>()
  return { ...crypto, timingSafeEqual: vi.fn(crypto.timingSafeEqual) }
})

const TOKEN = 'sidecar-test-token-0123456789abcdef'

let server: Server | undefined
afterEach(
  () =>
    new Promise<void>(done => {
      if (!server) return done()
      server.closeAllConnections()
      server.close(() => done())
    }),
)

/** Starts a sidecar with the options on 127.0.0.1, and gives its URL. */
async function listen(options: SidecarOptions): Promise<string> {
  server = createSidecar(options)
  await new Promise<void>(done => server!.listen(0, '127.0.0.1', done))
  return `http://127.0.0.1:${(server!.address() as AddressInfo).port}`
}

/** A renderer and an island renderer that keep each request. */
function recorders() {
  const pages: RenderRequest[] = []
  const islands: IslandRequest[] = []
  const render: Render = async request => {
    pages.push(request)
    return {
      status: 200,
      head: '',
      body: `<p>${request.url}</p>`,
      headers: {},
      state: { url: request.url, props: request.props },
    }
  }
  const renderIsland: RenderIsland = async request => {
    islands.push(request)
    return { status: 200, html: islandMarkup({ ...request, body: '<p>card</p>' }) }
  }
  return { render, renderIsland, pages, islands }
}

const page = JSON.stringify({ url: '/a', headers: { 'accept-language': 'fr' }, props: {} })
const island = JSON.stringify({ name: 'Card', props: {}, headers: { 'accept-language': 'fr' } })

/** Posts the body to the path, with the Authorization header when it is not undefined. */
const post = (base: string, path: string, body: string, authorization?: string) =>
  fetch(`${base}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(authorization === undefined ? {} : { authorization }),
    },
    body,
  })

describe('createSidecar with a token', () => {
  it('renders a page and an island when the request has the token', async () => {
    const { render, renderIsland, pages, islands } = recorders()
    const base = await listen({ render, renderIsland, token: TOKEN })
    const rendered = await post(base, '/render', page, `Bearer ${TOKEN}`)
    expect(rendered.status).toBe(200)
    expect((await rendered.json()).body).toBe('<p>/a</p>')
    const card = await post(base, '/island', island, `Bearer ${TOKEN}`)
    expect(card.status).toBe(200)
    expect(pages).toHaveLength(1)
    expect(islands).toHaveLength(1)
  })

  it('reads the scheme Bearer in each letter case', async () => {
    const base = await listen({ ...recorders(), token: TOKEN })
    for (const scheme of ['bearer', 'BEARER', 'Bearer'])
      expect((await post(base, '/render', page, `${scheme} ${TOKEN}`)).status).toBe(200)
  })

  it('answers 401 with WWW-Authenticate: Bearer and no detail for a missing or bad token', async () => {
    const { render, renderIsland, pages, islands } = recorders()
    const errors: unknown[] = []
    const base = await listen({
      render,
      renderIsland,
      token: TOKEN,
      onError: error => errors.push(error),
    })
    const bad = [
      undefined,
      '',
      'Bearer',
      'Bearer ',
      TOKEN,
      `Basic ${TOKEN}`,
      `Bearer ${TOKEN.slice(0, -1)}X`,
      `Bearer ${TOKEN.slice(0, -1)}`,
      `Bearer ${TOKEN}x`,
      `Bearer ${TOKEN.toUpperCase()}`,
      `Bearer ${TOKEN} ${TOKEN}`,
    ]
    for (const [path, body] of [
      ['/render', page],
      ['/island', island],
    ] as const) {
      for (const authorization of bad) {
        const response = await post(base, path, body, authorization)
        expect(response.status, `${path} with ${String(authorization)}`).toBe(401)
        expect(response.headers.get('www-authenticate')).toBe('Bearer')
        expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8')
        expect(await response.text()).toBe('{"error":"unauthorized"}')
      }
    }
    expect(pages).toEqual([])
    expect(islands).toEqual([])
    expect(errors).toEqual([])
  })

  it('checks the token before the path, the method and the body', async () => {
    const base = await listen({ ...recorders(), token: TOKEN, maxBodyBytes: 64 })
    expect((await fetch(`${base}/render`)).status).toBe(401)
    expect((await post(base, '/other', page)).status).toBe(401)
    expect((await post(base, '/render', '{nope')).status).toBe(401)
    expect((await post(base, '/render', 'x'.repeat(200))).status).toBe(401)
    // With the token, the answers are the answers of a sidecar with no token.
    expect(
      (await fetch(`${base}/render`, { headers: { authorization: `Bearer ${TOKEN}` } })).status,
    ).toBe(405)
    expect((await post(base, '/other', page, `Bearer ${TOKEN}`)).status).toBe(404)
    expect((await post(base, '/render', '{nope', `Bearer ${TOKEN}`)).status).toBe(400)
    expect((await post(base, '/render', 'x'.repeat(200), `Bearer ${TOKEN}`)).status).toBe(413)
  })

  it('keeps GET /health open, and the answer has no sign of the token', async () => {
    const base = await listen({ ...recorders(), token: TOKEN })
    const response = await fetch(`${base}/health`)
    expect(response.status).toBe(200)
    expect(response.headers.get('www-authenticate')).toBeNull()
    expect(await response.text()).toBe('ok')
  })

  it('does not give the Authorization header to the renderer', async () => {
    const { render, renderIsland, pages, islands } = recorders()
    const base = await listen({ render, renderIsland, token: TOKEN })
    await post(base, '/render', page, `Bearer ${TOKEN}`)
    await post(base, '/island', island, `Bearer ${TOKEN}`)
    expect(pages).toEqual([{ url: '/a', headers: { 'accept-language': 'fr' }, props: {} }])
    expect(islands).toEqual([{ name: 'Card', props: {}, headers: { 'accept-language': 'fr' } }])
  })

  it('compares the token with timingSafeEqual, on two digests of the same length', async () => {
    const base = await listen({ ...recorders(), token: TOKEN })
    const compare = vi.mocked(timingSafeEqual)
    for (const authorization of [
      `Bearer ${TOKEN}`,
      'Bearer x',
      `Bearer ${TOKEN}${TOKEN}`,
      undefined,
    ]) {
      compare.mockClear()
      await post(base, '/render', page, authorization)
      expect(compare).toHaveBeenCalledTimes(1)
      const [given, expected] = compare.mock.calls[0]! as [Buffer, Buffer]
      expect(given.byteLength).toBe(32)
      expect(expected.byteLength).toBe(32)
      expect(Buffer.from(given).includes(TOKEN)).toBe(false)
      expect(Buffer.from(expected).includes(TOKEN)).toBe(false)
    }
  })

  it('refuses a token that is too short or that has a character that is not visible ASCII', () => {
    const { render } = recorders()
    const bad = [
      '',
      'secret',
      'x'.repeat(31),
      `${'x'.repeat(32)} y`,
      `${'x'.repeat(32)}\n`,
      `${'x'.repeat(32)}é`,
    ]
    for (const token of bad) {
      let error: unknown
      try {
        createSidecar({ render, token })
      } catch (caught) {
        error = caught
      }
      expect(error, JSON.stringify(token)).toBeInstanceOf(TypeError)
      expect((error as Error).message).toMatch(/^the token must /)
      if (token !== '') expect((error as Error).message).not.toContain(token.trim())
    }
    expect(() => createSidecar({ render, token: 'x'.repeat(32) })).not.toThrow()
  })
})

describe('isLoopbackHost', () => {
  it('is true for 127.0.0.0/8, ::1 and localhost', () => {
    for (const host of [
      '127.0.0.1',
      '127.1.2.3',
      '127.255.255.254',
      '::1',
      '0:0:0:0:0:0:0:1',
      '::ffff:127.0.0.1',
      'localhost',
      'LOCALHOST',
    ])
      expect(isLoopbackHost(host), host).toBe(true)
  })

  it('is false for each other address and each other host name', () => {
    for (const host of [
      '0.0.0.0',
      '::',
      '10.0.0.5',
      '192.168.1.20',
      '128.0.0.1',
      '::ffff:10.0.0.1',
      'sidecar.internal',
      'localhost.example.com',
      'example.localhost',
      '',
    ])
      expect(isLoopbackHost(host), host).toBe(false)
  })
})
