// The client of the server functions: `serverFunction` gives an async function that calls
// `POST /_veneer/fn/<name>` of the host. The tests use a fake `fetch`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  serverFunction,
  ServerFunctionError,
  setServerFunctionPrefix,
  STATE_ID,
} from '@veneer-ts/ember'
import { camelToKebab, kebabToCamel } from '../src/server-functions'
import { openPage, type Page } from './support/dom'

const names = JSON.parse(
  readFileSync(new URL('../../ssr/tests/fixtures/function-names.json', import.meta.url), 'utf8'),
) as { valid: { kebab: string; camel: string }[] }

interface Call {
  url: string
  headers: Record<string, string>
  body: unknown
}

/** A fake `fetch` that records each call and gives `status` and `body` as the answer. */
function fakeFetch(status: number, body: unknown) {
  const calls: Call[] = []
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({
      url,
      headers: init.headers as Record<string, string>,
      body: JSON.parse(init.body as string),
    })
    const text = typeof body === 'string' ? body : JSON.stringify(body)
    return new Response(text, { status, headers: { 'content-type': 'application/json' } })
  })
  vi.stubGlobal('fetch', fetch)
  return calls
}

interface Args {
  postId: number
  body: string
  author?: { userId: number; name: string }
  tags?: string[]
}
interface Result {
  id: number
  authorName: string
}
const createComment = serverFunction<Args, Result>(
  'create-comment',
  {
    properties: {
      'post-id': {},
      body: {},
      author: { properties: { 'user-id': {}, name: {} } },
      tags: { items: {} },
    },
  },
  { properties: { id: {}, 'author-name': {} } },
)

afterEach(() => {
  vi.unstubAllGlobals()
  setServerFunctionPrefix('/_veneer/fn/')
})

describe('the names', () => {
  it('converts each valid name of the fixture in each direction', () => {
    for (const { kebab, camel } of names.valid) {
      expect(kebabToCamel(kebab)).toBe(camel)
      expect(camelToKebab(camel)).toBe(kebab)
    }
  })
})

describe('serverFunction', () => {
  it('posts the args with kebab case keys, and gives the value with camel case keys', async () => {
    const calls = fakeFetch(200, {
      ok: true,
      value: { id: 3, 'author-name': 'Ada', extra: 1 },
      refresh: false,
    })
    const value = await createComment({
      postId: 1,
      body: 'Hi',
      author: { userId: 2, name: 'Ada' },
      tags: ['a'],
    })
    expect(value).toEqual({ id: 3, authorName: 'Ada' })
    expect(calls).toEqual([
      {
        url: '/_veneer/fn/create-comment',
        headers: { 'Content-Type': 'application/json', 'Veneer-Function': '1' },
        body: {
          args: { 'post-id': 1, body: 'Hi', author: { 'user-id': 2, name: 'Ada' }, tags: ['a'] },
        },
      },
    ])
  })

  it('sends only the declared keys, and leaves out a key that is undefined', async () => {
    const calls = fakeFetch(200, { ok: true, value: { id: 1, 'author-name': 'x' }, refresh: false })
    await createComment({ postId: 1, body: 'Hi', tags: undefined, other: 1 } as Args)
    expect(calls[0]!.body).toEqual({ args: { 'post-id': 1, body: 'Hi' } })
  })

  it('gives its name on the wire', () => {
    expect(createComment.functionName).toBe('create-comment')
  })

  it('uses the prefix that setServerFunctionPrefix gives', async () => {
    const calls = fakeFetch(200, { ok: true, value: null, refresh: false })
    setServerFunctionPrefix('/api/fn/')
    await createComment({ postId: 1, body: 'Hi' })
    expect(calls[0]!.url).toBe('/api/fn/create-comment')
    expect(() => setServerFunctionPrefix('/api/fn')).toThrow(
      'the prefix of the server functions must end with "/"',
    )
  })

  it('throws a ServerFunctionError with the fields of a 422, in camel case', async () => {
    fakeFetch(422, {
      ok: false,
      error: {
        kind: 'invalid',
        fields: {
          body: ['must have 1 character or more'],
          'author.user-id': ['x'],
          'tags.0': ['y'],
        },
      },
    })
    const error = await createComment({ postId: 1, body: '' }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ServerFunctionError)
    expect(error).toMatchObject({
      name: 'ServerFunctionError',
      kind: 'invalid',
      status: 422,
      message: 'Some fields are not valid.',
      fields: { body: ['must have 1 character or more'], 'author.userId': ['x'], 'tags.0': ['y'] },
    })
  })

  it.each([
    [400, 'invalid', 'The server refused the call.'],
    [403, 'forbidden', 'You do not have permission to do this.'],
    [404, 'not-found', 'The server function is not available.'],
    [413, 'invalid', 'The server refused the call.'],
    [415, 'invalid', 'The server refused the call.'],
    [500, 'failed', 'The server function failed.'],
  ])('gives the kind and the status of a %i', async (status, kind, message) => {
    fakeFetch(status, { ok: false, error: { kind } })
    await expect(createComment({ postId: 1, body: 'Hi' })).rejects.toMatchObject({
      kind,
      status,
      message,
      fields: {},
    })
  })

  it('gives a kind from the status when the body is not the contract (a proxy page)', async () => {
    fakeFetch(502, '<html>Bad gateway</html>')
    await expect(createComment({ postId: 1, body: 'Hi' })).rejects.toMatchObject({
      kind: 'failed',
      status: 502,
    })
    fakeFetch(413, 'Too large')
    await expect(createComment({ postId: 1, body: 'Hi' })).rejects.toMatchObject({
      kind: 'invalid',
      status: 413,
    })
    fakeFetch(200, { value: 1 })
    await expect(createComment({ postId: 1, body: 'Hi' })).rejects.toMatchObject({
      kind: 'failed',
      status: 200,
    })
  })

  it('gives kind failed and status 0 when the server does not answer', async () => {
    const cause = new TypeError('Failed to fetch')
    vi.stubGlobal('fetch', () => Promise.reject(cause))
    const error = await createComment({ postId: 1, body: 'Hi' }).catch((e: unknown) => e)
    expect(error).toMatchObject({
      kind: 'failed',
      status: 0,
      message: 'The server did not answer.',
      cause,
    })
  })
})

describe('serverFunction in a page', () => {
  let page: Page | undefined
  beforeEach(() => {
    page = undefined
  })
  afterEach(async () => {
    await page?.close()
  })

  const state = (value: object) =>
    `<script type="application/json" id="${STATE_ID}">${JSON.stringify(value)}</script>`

  it('sends the CSRF token of the state script', async () => {
    page = openPage(state({ url: '/', props: {}, csrf: 'token-1' }))
    const calls = fakeFetch(200, { ok: true, value: null, refresh: false })
    await createComment({ postId: 1, body: 'Hi' })
    expect(calls[0]!.headers['X-CSRF-Token']).toBe('token-1')
  })

  it('sends no CSRF header when the state has no token', async () => {
    page = openPage(state({ url: '/', props: {} }))
    const calls = fakeFetch(200, { ok: true, value: null, refresh: false })
    await createComment({ postId: 1, body: 'Hi' })
    expect(calls[0]!.headers).not.toHaveProperty('X-CSRF-Token')
  })
})
