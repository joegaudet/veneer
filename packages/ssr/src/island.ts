import { scriptJson } from './state.js'

/**
 * The pattern of an island name. The markup puts the name in an attribute with no escaping, so
 * each implementation (Node, Ruby, Python) refuses a name that does not match.
 */
export const ISLAND_NAME = /^[A-Za-z][A-Za-z0-9_.-]*$/

/** True for a plain object (`{}` or `Object.create(null)`): not an array, a date or a class. */
export const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value))

/** The message for a bad island name. */
export const badIslandName = (name: unknown): string =>
  `island name ${JSON.stringify(name)} must match ${ISLAND_NAME}`

/** No island has this name. The sidecar answers 404 with the message. */
export class IslandNotFoundError extends Error {
  override name = 'IslandNotFoundError'
  constructor(island: string) {
    super(`no island ${island}`)
  }
}

/** The parts of the markup of an island. */
export interface IslandMarkupParts {
  name: string
  props: Record<string, unknown>
  /** The server HTML of the component, or `''` when the host falls back. */
  body: string
}

/**
 * The markup of an island, byte for byte as the contract gives it:
 *
 * ```html
 * <div data-veneer-island="NAME"><script type="application/json" data-veneer-props>PROPS</script><div data-veneer-root>BODY</div></div>
 * ```
 *
 * PROPS is the JSON of the props, with the escapes of `stateScript()`. This is the reference
 * implementation: `Veneer.island_markup` (Ruby) and `veneer_django.island_markup` (Python) give
 * the same bytes. It throws a `TypeError` for a bad name, or for props that are not an object.
 */
export function islandMarkup({ name, props, body }: IslandMarkupParts): string {
  if (typeof name !== 'string' || !ISLAND_NAME.test(name)) throw new TypeError(badIslandName(name))
  if (!isPlainObject(props)) throw new TypeError('props must be an object')
  return (
    `<div data-veneer-island="${name}">` +
    `<script type="application/json" data-veneer-props>${scriptJson(props)}</script>` +
    `<div data-veneer-root>${body}</div></div>`
  )
}
