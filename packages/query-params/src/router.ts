import type RouterService from '@ember/routing/router-service'
import type Route from '@ember/routing/route'
import type Transition from '@ember/routing/transition'
import type { QueryParamShape, QueryParamsDefinition, ValuesOf } from './define.js'

/** The options of each key in `Route#queryParams`. */
export interface RouteQueryParamOptions {
  /**
   * Run the model hooks of the route again when the param changes. Stock Ember does not run
   * them for a change of a query param only.
   */
  refreshModel?: boolean
  /** Replace the history entry, and do not push a new one, when the param changes. */
  replace?: boolean
}

/**
 * The `queryParams` declaration of a route, for each key of the definition.
 *
 * Ember keeps a query param in the URL only when a route or a controller declares it: at the
 * end of each transition, `finalizeQueryParamChange` (in `@ember/routing/route.ts`) puts only
 * the declared params into the new URL. A declaration on the route is enough: with no
 * controller, Ember makes one. The declaration has no default value, so Ember does not convert
 * the value. It gives the string of the URL to the model hook, and the definition parses it.
 *
 * ```ts
 * export default class SearchRoute extends Route {
 *   queryParams = routeQueryParams(searchParams, { refreshModel: true })
 *   model(params: Record<string, unknown>) {
 *     const { page, sort } = searchParams.parse(params)
 *   }
 * }
 * ```
 *
 * Do not give the controller of the route a property with the name of a key: Ember then uses
 * its value as the default and converts the value of the URL to its type.
 *
 * https://api.emberjs.com/ember/release/classes/Route/properties/queryParams?anchor=queryParams
 */
export function routeQueryParams<S extends QueryParamShape>(
  definition: QueryParamsDefinition<S>,
  options: RouteQueryParamOptions = {},
): Route['queryParams'] {
  const declaration: Route['queryParams'] = {}
  for (const key of definition.keys) declaration[key] = { ...options }
  return declaration
}

/** The options of `update`. */
export interface UpdateOptions {
  /** Replace the history entry (`router.replaceWith`), and do not push a new one. */
  replace?: boolean
}

/** The typed query params of the current route. */
export interface QueryParamsHandle<V> {
  /**
   * The typed values of the current URL. A getter: each read parses
   * `router.currentRoute.queryParams` again, so a template that reads it renders again after
   * each transition. In a model hook, parse the `params` of the hook: `currentRoute` changes
   * only at the end of the transition.
   */
  readonly values: V
  /**
   * Changes some values and transitions to the new URL, on the current route. A value that is
   * equal to its default, or `undefined`, goes out of the URL. A bad value in the URL goes out
   * too. Gives the transition of the router.
   */
  update(values: Partial<V>, options?: UpdateOptions): Transition
}

/**
 * The typed query params of the current route, on the public router service. The route must
 * declare the keys: see `routeQueryParams`.
 *
 * ```ts
 * export default class SearchControls extends Component {
 *   @service declare router: RouterService
 *   get search() {
 *     return queryParamsFor(this.router, searchParams)
 *   }
 *   next = () => this.search.update({ page: this.search.values.page + 1 })
 * }
 * ```
 *
 * The router service: https://api.emberjs.com/ember/release/classes/RouterService
 */
export function queryParamsFor<S extends QueryParamShape>(
  router: RouterService,
  definition: QueryParamsDefinition<S>,
): QueryParamsHandle<ValuesOf<S>> {
  // `currentRoute` is the RouteInfo of the leaf route. Its `queryParams` are the query params
  // of the whole URL, as strings. It is null before the first transition ends.
  // https://api.emberjs.com/ember/release/classes/RouterService/properties/currentRoute?anchor=currentRoute
  // https://api.emberjs.com/ember/release/classes/RouteInfo/properties/queryParams?anchor=queryParams
  const read = () => definition.parse(router.currentRoute?.queryParams ?? {})
  return {
    get values() {
      return read()
    },
    update(values, options = {}) {
      const queryParams = definition.toRouter({ ...read(), ...values })
      // A transition with only `queryParams` stays on the current route. Each key of the
      // definition is in `queryParams`, with `undefined` for a default, so Ember removes it.
      // https://api.emberjs.com/ember/release/classes/RouterService/methods/transitionTo?anchor=transitionTo
      // https://api.emberjs.com/ember/release/classes/RouterService/methods/replaceWith?anchor=replaceWith
      return options.replace
        ? router.replaceWith({ queryParams })
        : router.transitionTo({ queryParams })
    },
  }
}
