import Service from '@ember/service'
import type Owner from '@ember/owner'
import { readState, type VeneerState } from '../state.js'

export { readState, STATE_ID, type StateSource, type VeneerState } from '../state.js'

/**
 * The request that `@veneer-ts/ssr/ember` registers at `veneer:request` for each server render.
 * The renderer reads `status` after the render.
 */
export interface VeneerRequest {
  url: string
  headers: Record<string, string>
  props: Record<string, unknown>
  status: number
}

/**
 * The props that the host loaded for the page, on the server and in the browser.
 *
 * - On the server, the service reads the request of the render (`veneer:request`).
 * - In the browser, it reads the state script that the host put in the page.
 * - With no Veneer host, `props` is `{}` and `take()` gives undefined: the routes fetch, as in
 *   a stock Ember app.
 *
 * ```ts
 * export default class PostRoute extends Route {
 *   @service declare veneer: VeneerService
 *   model({ id }: { id: string }) {
 *     return this.veneer.take<Post>('post') ?? this.store.findRecord('post', id)
 *   }
 * }
 * ```
 */
export default class VeneerService extends Service {
  #request: VeneerRequest | undefined
  #state: VeneerState | undefined
  #taken = new Set<string>()

  constructor(owner: Owner) {
    super(owner)
    const request = owner.lookup('veneer:request')
    if (request) this.#request = request as VeneerRequest
    else if (typeof document !== 'undefined') this.#state = readState(document)
  }

  /** True in a server render. */
  get isServer(): boolean {
    return this.#request !== undefined
  }

  /** All the props of the page. `{}` without a Veneer host. */
  get props(): Record<string, unknown> {
    return this.#request?.props ?? this.#state?.props ?? {}
  }

  /** The request headers of a server render (names in lower case). `{}` in the browser. */
  get headers(): Record<string, string> {
    return this.#request?.headers ?? {}
  }

  /**
   * The prop `key`, one time only. The first visit to a route uses the props of the host. Each
   * later call gives undefined, so a later visit fetches fresh data.
   */
  take<T = unknown>(key: string): T | undefined {
    if (this.#taken.has(key)) return undefined
    this.#taken.add(key)
    return this.props[key] as T | undefined
  }

  /** Sets the status of a server render, such as 404. No effect in the browser. */
  setStatus(status: number): void {
    if (this.#request) this.#request.status = status
  }
}
