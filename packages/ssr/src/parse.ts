import type { RenderRequest } from './contract'

/** A render request that does not keep the contract. The message names the bad field. */
export class RenderRequestError extends Error {
  override name = 'RenderRequestError'
}

const KEYS = new Set(['url', 'headers', 'props'])

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value))

/**
 * A path on this site: it starts with one `/`, and it has no space and no control character.
 * `//host/x` is a URL of a different host, so it is refused.
 */
const isPath = (url: string): boolean =>
  url.startsWith('/') &&
  !url.startsWith('//') &&
  !/\s/.test(url) &&
  ![...url].some(char => char < ' ' || char === '\u007f')

/**
 * Reads a render request that the host sent, for example as JSON. This is the trust boundary:
 * the renderer reads only the request that this function returns. It throws a
 * `RenderRequestError` when the value does not keep the contract.
 */
export function parseRenderRequest(value: unknown): RenderRequest {
  if (!isPlainObject(value)) throw new RenderRequestError('a render request must be an object')
  for (const key of Object.keys(value))
    if (!KEYS.has(key)) throw new RenderRequestError(`a render request has no key "${key}"`)

  const { url, headers = {}, props = {} } = value
  if (typeof url !== 'string' || !isPath(url))
    throw new RenderRequestError('url must be a path on this site, for example "/posts/1"')

  if (!isPlainObject(headers)) throw new RenderRequestError('headers must be an object')
  const names: Record<string, string> = {}
  for (const [name, header] of Object.entries(headers)) {
    if (typeof header !== 'string')
      throw new RenderRequestError(`headers: the value of "${name}" must be a string`)
    names[name.toLowerCase()] = header
  }

  if (!isPlainObject(props)) throw new RenderRequestError('props must be an object')
  return { url, headers: names, props }
}
