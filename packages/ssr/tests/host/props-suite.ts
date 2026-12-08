// The props-only answer of each Node host adapter (step 4 of the server functions). The suite
// sends the `accept` and `answers` cases of `../fixtures/props-answers.json` through the app of
// the adapter, with the test tool of its framework, and compares the status, the body bytes and
// the three headers. The renderer is a sidecar that keeps each request, so the suite can check
// that a props-only answer sends no request to it.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import {
  createSidecar,
  createSidecarClient,
  FORM_COOKIE_DELETE,
  FORM_COOKIE_DELETE_SECURE,
  formCookie,
  propsAnswer,
  type Render,
  type RenderRequest,
  type VeneerHostOptions,
} from '@veneer-ts/ssr'
import fixture from '../fixtures/props-answers.json'
import type { HostApp } from './suite'

/** The test header that selects the `answers` case of a page of the host app (its index). */
export const ANSWER_CASE = 'x-answer-case'

interface AnswerCase {
  name: string
  state: { url: string; props: Record<string, unknown>; csrf?: string }
  status: number
  body: string
}
const answers: AnswerCase[] = fixture.answers

/**
 * The props and the status of a page of the host app. With the header `ANSWER_CASE`, they come
 * from that `answers` case of the fixture. Else the props are `pageProps` and the status is the
 * status of the app.
 */
export function hostPage(
  answerCase: string | null | undefined,
  pageProps: Record<string, unknown>,
): { props: Record<string, unknown>; status?: number } {
  const found = answerCase ? answers[Number(answerCase)] : undefined
  return found ? { props: found.state.props, status: found.status } : { props: pageProps }
}

const json = (response: { headers: Record<string, string> }) =>
  Object.fromEntries(Object.keys(fixture.headers).map(name => [name, response.headers[name]]))

export function propsSuite(
  framework: string,
  open: (options: VeneerHostOptions) => Promise<HostApp>,
  pageProps: Record<string, unknown>,
): void {
  describe(`${framework}, with the props-only answer`, () => {
    const seen: RenderRequest[] = []
    const render: Render = async request => {
      seen.push(request)
      return {
        status: 200,
        head: '',
        body: '<p>page</p>',
        headers: {},
        state: { url: request.url, props: request.props },
      }
    }
    let sidecar: Server
    let options: VeneerHostOptions
    beforeAll(async () => {
      sidecar = createSidecar({ render, onError: () => {} })
      await new Promise<void>(done => sidecar.listen(0, '127.0.0.1', done))
      const { port } = sidecar.address() as AddressInfo
      options = createSidecarClient({ url: `http://127.0.0.1:${port}`, timeout: 10_000 })
    })
    let down: VeneerHostOptions
    beforeAll(async () => {
      const closed = createServer()
      await new Promise<void>(done => closed.listen(0, '127.0.0.1', done))
      const { port } = closed.address() as AddressInfo
      await new Promise<void>(done => closed.close(() => done()))
      down = createSidecarClient({ url: `http://127.0.0.1:${port}` })
    })
    afterAll(
      () =>
        new Promise<void>(done => {
          sidecar.closeAllConnections()
          sidecar.close(() => done())
        }),
    )

    for (const accept of fixture.accept) {
      const label = accept.accept === undefined ? 'no Accept header' : JSON.stringify(accept.accept)
      it(`gives the ${accept.props ? 'props' : 'page'} for ${label}`, async () => {
        const app = await open(options)
        seen.length = 0
        const headers: Record<string, string> = { 'accept-language': 'en' }
        if (accept.accept !== undefined) headers['accept'] = accept.accept
        const response = await app.get('/posts/1?tab=comments', headers)
        expect(response.status).toBe(200)
        if (accept.props) {
          expect(json(response)).toEqual(fixture.headers)
          expect(response.body).toBe(
            propsAnswer({ url: '/posts/1?tab=comments', props: pageProps }).body,
          )
          expect(seen).toEqual([])
        } else {
          expect(response.headers['content-type']).toBe('text/html; charset=utf-8')
          expect(response.headers['vary']).toBe('Accept')
          expect(response.body).toContain('<p>page</p>')
          expect(seen).toHaveLength(1)
        }
      })
    }

    // A Node host has no CSRF token, so the state of its page never has `csrf`.
    for (const [index, answer] of answers.entries()) {
      if (answer.state.csrf !== undefined) continue
      it(`answers ${answer.name}`, async () => {
        const app = await open(options)
        seen.length = 0
        const response = await app.get(answer.state.url, {
          accept: fixture.mediaType,
          [ANSWER_CASE]: String(index),
        })
        expect(response.status).toBe(answer.status)
        expect(json(response)).toEqual(fixture.headers)
        expect(response.body).toBe(answer.body)
        expect(seen).toEqual([])
      })
    }

    // A form post with no JavaScript failed: the next page reads the veneer-form cookie.
    const form = { name: 'create-comment', error: { kind: 'failed' as const }, values: {} }
    const cookie = `theme=dark; ${formCookie(form, { secure: false }).split(';')[0]}`

    it('sends the form of the cookie to the sidecar, puts it in the state, and deletes the cookie', async () => {
      const app = await open(options)
      seen.length = 0
      const response = await app.get('/posts/1', { cookie })
      expect(response.status).toBe(200)
      expect(seen.map(request => request.form)).toEqual([form])
      expect(response.body).toContain('"form":{"name":"create-comment","error":{"kind":"failed"}')
      expect(response.headers['set-cookie']).toBe(FORM_COOKIE_DELETE)
    })

    it('puts the form of the cookie in the props-only answer, and deletes the cookie', async () => {
      const app = await open(options)
      const response = await app.get('/posts/1', { cookie, accept: fixture.mediaType })
      expect(response.body).toBe(propsAnswer({ url: '/posts/1', props: pageProps, form }).body)
      expect(response.headers['set-cookie']).toBe(FORM_COOKIE_DELETE)
    })

    // On HTTPS the cookie is __Host-veneer-form. The adapter must tell the host the scheme of the
    // request, else the page reads the plain cookie and the state of the form post is lost.
    it('reads and deletes __Host-veneer-form on HTTPS, and ignores a plain veneer-form', async () => {
      const app = await open(options)
      if (!app.getHttps) throw new Error('the adapter test must give getHttps')
      const secure = `theme=dark; ${formCookie(form, { secure: true }).split(';')[0]}`
      seen.length = 0
      const response = await app.getHttps('/posts/1', { cookie: secure })
      expect(seen.map(request => request.form)).toEqual([form])
      expect(response.headers['set-cookie']).toBe(FORM_COOKIE_DELETE_SECURE)
      seen.length = 0
      const plain = await app.getHttps('/posts/1', { cookie })
      expect(seen.map(request => request.form)).toEqual([undefined])
      expect(plain.headers['set-cookie']).toBeUndefined()
    })

    it('gives the props when the sidecar does not run, with fallback: false', async () => {
      const app = await open({ ...down, fallback: false })
      const response = await app.get('/posts/1', { accept: fixture.mediaType })
      expect(response.status).toBe(200)
      expect(response.body).toBe(propsAnswer({ url: '/posts/1', props: pageProps }).body)
    })

    it('adds Vary: Accept to the page for the browser only', async () => {
      const app = await open({ ...down, logger: { warn: () => {} } })
      const response = await app.get('/posts/1', { 'accept-language': 'en' })
      expect(response.status).toBe(200)
      expect(response.headers['vary']).toBe('Accept')
    })
  })
}
