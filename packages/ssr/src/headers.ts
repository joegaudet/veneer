/**
 * The request headers that go to the renderer by default: the list of `Veneer.forwarded_headers`
 * (Rails, `config.forward_headers`) and of `FORWARD_HEADERS` (Django).
 */
export const DEFAULT_FORWARD_HEADERS: readonly string[] = ['accept-language']

/** The headers of a Web `Request` (or an object with the same `get`). */
export interface HeaderGetter {
  get(name: string): string | null
}

/**
 * The headers of a request: Web `Headers` (Hono, Next.js, a Fetch handler) or the headers
 * object of Node (`IncomingMessage#headers`: Express, Fastify, NestJS).
 */
export type HeaderSource =
  HeaderGetter | Readonly<Record<string, string | readonly string[] | undefined>>

const isGetter = (headers: HeaderSource): headers is HeaderGetter =>
  typeof headers.get === 'function'

/**
 * The request headers that the renderer gets: each header of `names` that the request has, with
 * the name in lower case. No other header goes to the renderer, so do not add `cookie` or
 * `authorization`: load the data in the host and send it as props. A header that the request
 * has more than one time gives its values joined with `, `.
 */
export function forwardedHeaders(
  headers: HeaderSource,
  names: readonly string[] = DEFAULT_FORWARD_HEADERS,
): Record<string, string> {
  const read = isGetter(headers) ? (name: string) => headers.get(name) : byName(headers)
  const forwarded: Record<string, string> = {}
  for (const name of names.map(name => name.toLowerCase())) {
    const value = read(name)
    if (typeof value === 'string') forwarded[name] = value
  }
  return forwarded
}

/** Reads a headers object by the name in lower case, whatever the case of its keys. */
function byName(
  headers: Readonly<Record<string, string | readonly string[] | undefined>>,
): (name: string) => string | undefined {
  const values = new Map<string, string>()
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined) continue
    values.set(name.toLowerCase(), typeof value === 'string' ? value : value.join(', '))
  }
  return name => values.get(name)
}
