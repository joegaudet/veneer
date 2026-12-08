// The shared server function tests of the Node host adapters. Each adapter mounts an app of its
// framework with the functions of `fixture-functions.ts` and `whoami`, and sends each case of
// fixtures/function-calls.json for an origin host with the test tool of its framework. The
// status, the body bytes and the two headers must be the same as the fixture.
import { describe, expect, it, vi } from 'vitest'
import { request } from 'node:http'
import { z } from 'zod'
import {
  FUNCTION_PREFIX,
  FunctionResultError,
  serverFunction,
  type VeneerLogger,
} from '@veneer-ts/ssr'
import * as fixtureFunctions from './fixture-functions'
import { callFixture, caseBody } from './reference-host'
import { formCaseRequest, formFixture } from './form-host'

/** The answer of the app of the adapter. */
export interface FunctionResponse {
  status: number
  /** The headers of the answer, with each name in lower case. */
  headers: Record<string, string>
  body: string
}

/** The app of the adapter. */
export interface FunctionApp {
  /** Sends `POST url` with these headers and body bytes, with the test tool of the framework. */
  post(
    url: string,
    headers: Record<string, string>,
    body: Uint8Array<ArrayBuffer>,
  ): Promise<FunctionResponse>
  close(): Promise<void>
}

/**
 * The options of the adapter for the app of the suite. The adapter also gives each function the
 * context `{ user }`: `user` is the value of the `x-user` header, which the `context` option
 * reads from the request object of the framework.
 */
export interface FunctionMount {
  functions: Record<string, unknown>
  logger: VeneerLogger
  allowedOrigins?: string[]
}

/** A function that returns the user of its context. */
export const whoami = serverFunction({
  args: z.object({}),
  result: z.object({ user: z.string() }),
  run: (_args, { context }: { context: { user: string } }) => ({ user: context.user }),
})

const call = (functions: Record<string, unknown>) => ({ ...functions, whoami })

const nothing = (origin: string, extra: Record<string, string> = {}) => ({
  host: 'app.test',
  origin,
  'content-type': 'application/json',
  'veneer-function': '1',
  ...extra,
})
const empty = new TextEncoder().encode('{"args":{}}')

/** What the app of the adapter can do. `https`: it reads the scheme of the URL of `post`. */
export interface SuiteOptions {
  https?: boolean
}

export function functionSuite(
  name: string,
  mount: (options: FunctionMount) => Promise<FunctionApp>,
  options: SuiteOptions = {},
): void {
  describe(`server functions (${name})`, () => {
    const cases = callFixture.cases.filter(c => c.hosts !== 'csrf')

    it.each(cases.map(c => [c.name, c] as const))('%s', async (_name, fixtureCase) => {
      const logger = { warn: vi.fn(), error: vi.fn() }
      const app = await mount({ functions: call(fixtureFunctions), logger })
      try {
        const { request } = fixtureCase
        const answer = await app.post(
          `${callFixture.origin}${request.path}`,
          request.headers,
          caseBody(request),
        )
        expect({ status: answer.status, body: answer.body }).toEqual(fixtureCase.response)
        expect(answer.headers['content-type']).toMatch(/^application\/json(;|$)/)
        expect(answer.headers['cache-control']).toBe('no-store')
        // A 500 logs the error, with its message. The answer does not have the message.
        if (answer.status === 500)
          expect(logger.error).toHaveBeenCalledWith(
            `veneer: the server function ${request.path.slice(FUNCTION_PREFIX.length)} failed`,
            request.path.endsWith('/fail')
              ? expect.objectContaining({ message: 'secret: the password is hunter2' })
              : expect.any(FunctionResultError),
          )
        else expect(logger.error).not.toHaveBeenCalled()
      } finally {
        await app.close()
      }
    })

    it('gives each function the context of the request', async () => {
      const app = await mount({ functions: call(fixtureFunctions), logger: console })
      try {
        const answer = await app.post(
          'http://app.test/_veneer/fn/whoami',
          nothing('http://app.test', { 'x-user': 'ann' }),
          empty,
        )
        expect(answer.body).toBe('{"ok":true,"value":{"user":"ann"},"refresh":false}')
      } finally {
        await app.close()
      }
    })

    it('accepts an Origin of allowedOrigins, and the site', async () => {
      const app = await mount({
        functions: call(fixtureFunctions),
        logger: console,
        allowedOrigins: ['https://blog.example'],
      })
      try {
        for (const [origin, status] of [
          ['https://blog.example', 200],
          ['http://app.test', 200],
          ['https://other.example', 403],
        ] as const) {
          const answer = await app.post(
            'http://app.test/_veneer/fn/nothing',
            nothing(origin),
            empty,
          )
          expect([origin, answer.status]).toEqual([origin, status])
        }
      } finally {
        await app.close()
      }
    })
  })
  // The same app gets the form post cases.
  formSuite(name, mount, options)
}

/**
 * The form post cases of fixtures/form-calls.json for an origin host (kind `all` and `origin`),
 * through the app of the adapter. The status, the body bytes and each header of the case must be
 * the same. A case with no `set-cookie` must give no `set-cookie`.
 */
export function formSuite(
  name: string,
  mount: (options: FunctionMount) => Promise<FunctionApp>,
  { https = false }: SuiteOptions = {},
): void {
  describe(`form posts (${name})`, () => {
    // An HTTPS case (`secure`) runs only on an app that reads the scheme of the URL.
    const cases = formFixture.cases.filter(c => c.hosts !== 'csrf' && (https || !c.request.secure))

    it.each(cases.map(c => [c.name, c] as const))('%s', async (_name, fixtureCase) => {
      const logger = { warn: vi.fn(), error: vi.fn() }
      const app = await mount({ functions: call(fixtureFunctions), logger })
      try {
        const { request, response } = fixtureCase
        const { headers, body } = formCaseRequest(request, 'origin')
        const site = request.secure ? headers['origin']! : formFixture.origin
        const answer = await app.post(`${site}${request.path}`, headers, body)
        expect({ status: answer.status, body: answer.body }).toEqual({
          status: response.status,
          body: response.body,
        })
        for (const [header, value] of Object.entries(response.headers))
          if (header === 'content-type')
            expect(answer.headers[header]).toMatch(/^application\/json(;|$)/)
          else expect([header, answer.headers[header]]).toEqual([header, value])
        if (!('set-cookie' in response.headers))
          expect(answer.headers['set-cookie']).toBeUndefined()
      } finally {
        await app.close()
      }
    })
  })
}

/**
 * Sends a POST to a Node server on `port` with `node:http`, with these headers and bytes only.
 * (`fetch` adds a content type and refuses the Host header.)
 */
export function httpPost(
  port: number,
  url: string,
  headers: Record<string, string>,
  body: Uint8Array,
): Promise<FunctionResponse> {
  const { pathname, search } = new URL(url)
  return new Promise((resolve, reject) => {
    const req = request({ port, method: 'POST', path: `${pathname}${search}`, headers }, res => {
      const chunks: Buffer[] = []
      res.on('data', (chunk: Buffer) => chunks.push(chunk))
      res.on('end', () =>
        resolve({
          status: res.statusCode ?? 0,
          headers: Object.fromEntries(
            Object.entries(res.headers).map(([name, value]) => [name, String(value)]),
          ),
          body: Buffer.concat(chunks).toString('utf8'),
        }),
      )
    })
    req.on('error', reject)
    req.end(body)
  })
}
