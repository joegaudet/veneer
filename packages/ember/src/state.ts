// The state script of a page: the host writes it, and the app reads it in the browser. This
// module imports nothing from Ember, so the client of the server functions can read the CSRF
// token without the service.

/** The state that the host puts in the page: `stateScript()` of `@veneer-ts/ssr` writes it. */
export interface VeneerState {
  url: string
  props: Record<string, unknown>
  /**
   * The CSRF token of the host (Rails, Django, Laravel), when it has one. Each server function
   * call sends it in the `X-CSRF-Token` header.
   */
  csrf?: string
}

/** The id of the state script. It is the same as `STATE_ID` of `@veneer-ts/ssr`. */
export const STATE_ID = 'veneer-state'

/** The part of a document that `readState` uses. */
export interface StateSource {
  getElementById(id: string): { textContent: string | null } | null
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Reads the state script of a page that the sidecar rendered. Returns undefined when the page
 * has no state script, or when its text is not a state: the app then runs without Veneer. A
 * `csrf` that is not a string is not in the result.
 */
export function readState(source: StateSource): VeneerState | undefined {
  const text = source.getElementById(STATE_ID)?.textContent
  if (!text) return undefined
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return undefined
  }
  if (!isRecord(value) || typeof value['url'] !== 'string' || !isRecord(value['props']))
    return undefined
  const state: VeneerState = { url: value['url'], props: value['props'] }
  if (typeof value['csrf'] === 'string') state.csrf = value['csrf']
  return state
}
