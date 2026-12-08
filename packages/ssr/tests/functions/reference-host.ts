// A reference host for the cases of fixtures/function-calls.json. It uses only the contract
// parts of `@veneer-ts/ssr` (the checks, the schema check and the result), so the cases test
// those parts. The Node adapters of step 2 do the same steps in each framework.
import { readFileSync } from 'node:fs'
import {
  camelToKebab,
  checkFunctionArgs,
  FUNCTION_PREFIX,
  functionResultJson,
  isFunctionName,
  kebabToCamel,
  MAX_FUNCTION_BODY_BYTES,
  parseFunctionBody,
  parseManifest,
  renameKeys,
  shapeResult,
  type FunctionResult,
  type FunctionSchema,
  type ManifestFunction,
} from '@veneer-ts/ssr'

export interface CallCase {
  name: string
  hosts: 'all' | 'csrf' | 'origin'
  request: {
    method: string
    path: string
    headers: Record<string, string>
    body: string
    padTo?: number
  }
  response: { status: number; body: string }
}

export interface CallFixture {
  origin: string
  maxBodyBytes: number
  maxDepth: number
  cases: CallCase[]
}

const fixture = (name: string): string =>
  readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8')

export const callFixture = JSON.parse(fixture('function-calls.json')) as CallFixture
export const manifestText = fixture('function-manifest.json')
export const manifest = parseManifest(JSON.parse(manifestText))

/** The body bytes of a case, with the spaces of `padTo`. */
export function caseBody(request: CallCase['request']): Uint8Array<ArrayBuffer> {
  const bytes = new TextEncoder().encode(request.body)
  if (request.padTo === undefined) return bytes
  const padded = new Uint8Array(request.padTo).fill(0x20)
  padded.set(bytes)
  return padded
}

/** The functions of the fixture, as a Node host writes them: camel case keys. */
const run: Record<string, (args: Record<string, unknown>) => { value: unknown; refresh: boolean }> =
  {
    'bad-result': () => ({ value: 'three', refresh: false }),
    'create-comment': args => ({ value: { id: 3, body: args['body'] }, refresh: true }),
    echo: args => ({ value: args, refresh: false }),
    fail: () => {
      throw new Error('secret: the password is hunter2')
    },
    leak: () => ({ value: { id: 1, passwordDigest: 'secret' }, refresh: false }),
    nothing: () => ({ value: null, refresh: false }),
  }

export const TOKEN = 'the-csrf-token-of-the-session'
const answer = (status: number, result: FunctionResult) => ({
  status,
  body: functionResultJson(result),
})
const refuse = (status: number, kind: 'forbidden' | 'not-found' | 'invalid' | 'failed') =>
  answer(status, { ok: false, error: { kind } })

/** The checks of a host before it runs a function: a refusal, or the entry and the checked args. */
export type Checked =
  | { answer: { status: number; body: string } }
  | { entry: ManifestFunction; args: Record<string, unknown> }

/**
 * Does each check of a host of the kind `kind` before the run: the Origin and the CSRF token or
 * the Veneer-Function header, a name of `functions`, the content type, the size, the body and
 * the schema.
 */
export function checkCall(
  request: CallCase['request'],
  kind: 'csrf' | 'origin',
  functions: readonly ManifestFunction[] = manifest.functions,
): Checked {
  const headers = Object.fromEntries(
    Object.entries(request.headers).map(([k, v]) => [k, v === '{csrf}' ? TOKEN : v]),
  )
  // 1. The Origin, then the CSRF token or the Veneer-Function header.
  const origin = headers['origin']
  if (origin === undefined ? kind === 'origin' : origin !== callFixture.origin)
    return { answer: refuse(403, 'forbidden') }
  if (kind === 'csrf' ? headers['x-csrf-token'] !== TOKEN : headers['veneer-function'] !== '1')
    return { answer: refuse(403, 'forbidden') }
  // 2. A declared name.
  const name = request.path.slice(FUNCTION_PREFIX.length)
  const entry = isFunctionName(name) ? functions.find(f => f.name === name) : undefined
  if (!request.path.startsWith(FUNCTION_PREFIX) || entry === undefined)
    return { answer: refuse(404, 'not-found') }
  // 3. The content type and the size, then the body.
  const type = (headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase()
  if (type !== 'application/json') return { answer: refuse(415, 'invalid') }
  const bytes = caseBody(request)
  if (bytes.byteLength > MAX_FUNCTION_BODY_BYTES) return { answer: refuse(413, 'invalid') }
  let args: Record<string, unknown>
  try {
    args = parseFunctionBody(new TextDecoder('utf-8', { fatal: true }).decode(bytes)).args
  } catch {
    return { answer: refuse(400, 'invalid') }
  }
  // 4. The schema.
  const checked = checkFunctionArgs(entry.args, args)
  if (!checked.ok)
    return {
      answer: answer(422, { ok: false, error: { kind: 'invalid', fields: checked.fields } }),
    }
  return { entry, args: checked.value }
}

/** Runs a function of the host manifest with the checked args. */
export function runHostFunction(
  entry: ManifestFunction,
  args: Record<string, unknown>,
): { status: number; body: string } {
  // 5. The function, and its value through the result schema.
  try {
    const hostArgs = renameKeys(entry.args, args, kebabToCamel) as Record<string, unknown>
    const { value, refresh } = run[entry.name]!(hostArgs)
    const result: FunctionSchema = entry.result
    return answer(200, { ok: true, value: shapeResult(result, value, kebabToCamel), refresh })
  } catch {
    return refuse(500, 'failed')
  }
}

/** Runs one case on a host of the kind `kind`. */
export function call(
  request: CallCase['request'],
  kind: 'csrf' | 'origin',
): { status: number; body: string } {
  const checked = checkCall(request, kind)
  return 'answer' in checked ? checked.answer : runHostFunction(checked.entry, checked.args)
}

export { camelToKebab }
