// A reference forwarder for the host cases of fixtures/function-forward.json: the steps of a
// Ruby, Python or PHP host for a call of a "js" function. It does the checks of
// `reference-host.ts` with the merged manifest, then posts the call to the sidecar over HTTP,
// with the token, and gives the client the answer of the sidecar or 500 `failed`.
import { readFileSync } from 'node:fs'
import { functionResultJson, parseManifest } from '@veneer-ts/ssr'
import { isPlainObject } from '../../src/island'
import {
  checkCall,
  manifest as hostManifest,
  runHostFunction,
  type CallCase,
} from './reference-host'

export interface SidecarCase {
  name: string
  body: string
  response: { status: number; body: string }
}

export interface ForwardCase {
  name: string
  request: CallCase['request']
  context: Record<string, unknown>
  sidecarRequest: { name: string; args: unknown; context: unknown } | null
  sidecarAnswer?: { status: number; body: string } | 'refused' | 'timeout'
  response: { status: number; body: string }
}

export interface ForwardFixture {
  manifest: unknown
  sidecar: { token: string; functionTimeoutMs: number; cases: SidecarCase[] }
  host: { token: string; hostTimeoutMs: number; cases: ForwardCase[] }
}

export const forwardFixture = JSON.parse(
  readFileSync(new URL('../fixtures/function-forward.json', import.meta.url), 'utf8'),
) as ForwardFixture

const jsManifest = parseManifest(forwardFixture.manifest)
// One manifest for the host: its own functions and the functions of the JS manifest.
const functions = parseManifest({
  version: 1,
  functions: [...hostManifest.functions, ...jsManifest.functions],
}).functions

const FAILED = { status: 500, body: functionResultJson({ ok: false, error: { kind: 'failed' } }) }

const isStringList = (value: unknown): boolean =>
  Array.isArray(value) && value.every(item => typeof item === 'string')

/** True when `text` is the body of the contract for `status` (200, 404, 422 or 500). */
export function isContractAnswer(status: number, text: string): boolean {
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return false
  }
  if (!isPlainObject(body)) return false
  const keys = Object.keys(body).sort().join()
  if (status === 200)
    return (
      keys === 'ok,refresh,value' && body['ok'] === true && typeof body['refresh'] === 'boolean'
    )
  const error = body['error']
  if (keys !== 'error,ok' || body['ok'] !== false || !isPlainObject(error)) return false
  const errorKeys = Object.keys(error).sort().join()
  if (status === 404) return errorKeys === 'kind' && error['kind'] === 'not-found'
  if (status === 500) return errorKeys === 'kind' && error['kind'] === 'failed'
  if (status === 422)
    return (
      errorKeys === 'fields,kind' &&
      error['kind'] === 'invalid' &&
      isPlainObject(error['fields']) &&
      Object.values(error['fields']).every(isStringList)
    )
  return false
}

export interface ForwardOptions {
  /** The URL of the sidecar, with no path. */
  sidecarUrl: string
  token: string
  timeoutMs: number
  /** Gets the cause of each 500 that the host gives for an answer of the sidecar. */
  log: (message: string) => void
}

/** Answers one call of the client on a host of the kind `kind`. */
export async function forward(
  request: CallCase['request'],
  kind: 'csrf' | 'origin',
  context: () => Record<string, unknown>,
  options: ForwardOptions,
): Promise<{ status: number; body: string }> {
  const checked = checkCall(request, kind, functions)
  if ('answer' in checked) return checked.answer
  if (checked.entry.runtime === 'host') return runHostFunction(checked.entry, checked.args)
  try {
    const response = await fetch(`${options.sidecarUrl}/function`, {
      method: 'POST',
      headers: { authorization: `Bearer ${options.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: checked.entry.name, args: checked.args, context: context() }),
      signal: AbortSignal.timeout(options.timeoutMs),
    })
    const text = await response.text()
    if (isContractAnswer(response.status, text)) return { status: response.status, body: text }
    options.log(`veneer: the sidecar answered ${response.status} for ${checked.entry.name}`)
  } catch (error) {
    // The message of a fetch error has the URL and the cause, never the headers.
    options.log(`veneer: the sidecar call of ${checked.entry.name} failed: ${String(error)}`)
  }
  return FAILED
}
