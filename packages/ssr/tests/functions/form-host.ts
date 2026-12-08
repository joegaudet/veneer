// A reference host for the cases of fixtures/form-calls.json: a form post to the endpoint of a
// server function. It uses the contract parts of `@veneer-ts/ssr` (the form body, the args, the
// return path and the cookie) and the run of reference-host.ts, so the cases test those parts.
import { readFileSync } from 'node:fs'
import {
  checkFunctionArgs,
  FORM_CONTENT_TYPE,
  formArgs,
  formCookie,
  formValues,
  FUNCTION_PREFIX,
  functionResultJson,
  isFunctionName,
  MAX_FUNCTION_BODY_BYTES,
  parseFormBody,
  returnPath,
  type FormFields,
  type FormState,
  type FunctionError,
} from '@veneer-ts/ssr'
import { caseBody, manifest, runHostFunction, TOKEN, type CallCase } from './reference-host'

export interface FormAnswer {
  status: number
  headers: Record<string, string>
  body: string
}

/** The request of a form case. `secure`: an HTTPS request, with the Origin `https://app.test`. */
export type FormRequest = CallCase['request'] & { secure?: boolean }

export interface FormCase {
  name: string
  hosts: 'all' | 'csrf' | 'origin'
  request: FormRequest
  response: FormAnswer
}

export interface FormFixture {
  origin: string
  csrfField: string
  maxBodyBytes: number
  deleteCookie: string
  deleteCookieSecure: string
  cases: FormCase[]
  pageCookie: { name: string; secure?: boolean; cookie: string; form: FormState | null }[]
}

export const formFixture = JSON.parse(
  readFileSync(new URL('../fixtures/form-calls.json', import.meta.url), 'utf8'),
) as FormFixture

const JSON_HEADERS = { 'content-type': 'application/json', 'cache-control': 'no-store' }
const json = (status: number, body: string): FormAnswer => ({ status, headers: JSON_HEADERS, body })
const refuse = (status: number, kind: FunctionError['kind']): FormAnswer =>
  json(status, functionResultJson({ ok: false, error: { kind } }))

/** The last text of a field, or undefined. */
const last = (fields: FormFields, name: string): string | undefined =>
  fields.filter(([field]) => field === name).at(-1)?.[1]

/**
 * The headers and the body bytes of a case for a host of the kind `kind`, with the placeholders
 * `{csrf}` and `{csrfField}` replaced (see the `about` of the fixture).
 */
export function formCaseRequest(
  request: CallCase['request'],
  kind: 'csrf' | 'origin',
): { headers: Record<string, string>; body: Uint8Array<ArrayBuffer> } {
  const field = kind === 'csrf' ? formFixture.csrfField : undefined
  const headers = Object.fromEntries(
    Object.entries(request.headers).map(([k, v]) => [k, v === '{csrf}' ? TOKEN : v]),
  )
  const text = request.body
    .replace('{csrfField}', field === undefined ? '' : `${field}=${encodeURIComponent(TOKEN)}&`)
    .replaceAll('{csrf}', encodeURIComponent(TOKEN))
  return { headers, body: caseBody({ ...request, body: text }) }
}

/** Runs one form case on a host of the kind `kind`, in the order of the `about` of the fixture. */
export function formCall(request: FormRequest, kind: 'csrf' | 'origin'): FormAnswer {
  const field = kind === 'csrf' ? formFixture.csrfField : undefined
  const { headers, body: bytes } = formCaseRequest(request, kind)
  // 1. The Origin: the site, in the scheme of the request.
  const secure = request.secure === true
  const site = secure ? formFixture.origin.replace(/^http:/, 'https:') : formFixture.origin
  const origin = headers['origin']
  if (origin === undefined ? kind === 'origin' : origin !== site) return refuse(403, 'forbidden')
  // 2. The content type, the size and the form body.
  const type = (headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase()
  if (type !== FORM_CONTENT_TYPE) return refuse(415, 'invalid')
  if (bytes.byteLength > MAX_FUNCTION_BODY_BYTES) return refuse(413, 'invalid')
  let fields: FormFields
  try {
    fields = parseFormBody(bytes)
  } catch {
    return refuse(400, 'invalid')
  }
  // 3. The CSRF token, in the header or in the field.
  if (field !== undefined && headers['x-csrf-token'] !== TOKEN && last(fields, field) !== TOKEN)
    return refuse(403, 'forbidden')
  // 4. A declared name.
  const name = request.path.slice(FUNCTION_PREFIX.length)
  const entry = isFunctionName(name) ? manifest.functions.find(f => f.name === name) : undefined
  if (!request.path.startsWith(FUNCTION_PREFIX) || entry === undefined)
    return refuse(404, 'not-found')
  // 5. The args, then the run. The JavaScript path gets the JSON answer; a form gets a 303.
  const js = headers['veneer-function'] === '1'
  const back = (error?: FunctionError): FormAnswer => {
    const values = formValues(entry.args, fields, field)
    const cookie: Record<string, string> = error
      ? { 'set-cookie': formCookie({ name, error, values }, { secure }) }
      : {}
    const location = returnPath(last(fields, '_veneer_return'))
    return { status: 303, headers: { location, 'cache-control': 'no-store', ...cookie }, body: '' }
  }
  const checked = checkFunctionArgs(entry.args, formArgs(entry.args, fields, field))
  if (!checked.ok) {
    const error: FunctionError = { kind: 'invalid', fields: checked.fields }
    return js ? json(422, functionResultJson({ ok: false, error })) : back(error)
  }
  const run = runHostFunction(entry, checked.value)
  if (js) return json(run.status, run.body)
  return run.status === 200 ? back() : back({ kind: 'failed' })
}
