import type RouterService from '@ember/routing/router-service'

// The router service API: ember-source/types/stable/@ember/routing/router-service.d.ts and
// https://api.emberjs.com/ember/release/classes/RouterService. The typed router keeps the order
// of the arguments: the route name, the models, then the options with the query params.

/**
 * The shape of `RouteModels`, the map that `veneer-routes generate` writes: for each route, one
 * item for each model, with the names of the dynamic segments that the model fills.
 */
export type RouteModelMap<Map> = { readonly [Name in keyof Map]: readonly (readonly string[])[] }

/** An id: a string or a number. Ember puts it in the URL, and the model hook of the route runs. */
export type RouteId = string | number

/**
 * A model object. Ember uses it as the model, and does not run the model hook. An object with a
 * `queryParams` key is not a model: Ember reads it as the options (`extractRouteArgs` in
 * @ember/routing/lib/utils.js).
 */
export type RouteModelObject = object & { readonly queryParams?: never }

/** The last argument of a transition: `{ queryParams: { sort: 'new' } }`. */
export interface TransitionOptions {
  queryParams: Record<string, unknown>
}

/**
 * The arguments for one model. router_js fills the dynamic segments of a route with one model
 * object, or with one id for each segment (`createParamHandlerInfo` and
 * `getHandlerInfoForDynamicSegment` in router_js/index.js).
 */
type ModelArgs<Segments extends readonly string[]> = Segments extends readonly [string]
  ? [RouteId | RouteModelObject]
  : [RouteModelObject] | { -readonly [Index in keyof Segments]: RouteId }

type AllModelArgs<Models> = Models extends readonly [
  infer First extends readonly string[],
  ...infer Rest,
]
  ? [...ModelArgs<First>, ...AllModelArgs<Rest>]
  : []

/** The arguments after the route name: each model, then the options if there are any. */
export type RouteArgs<Map extends RouteModelMap<Map>, Name extends keyof Map> =
  AllModelArgs<Map[Name]> | [...AllModelArgs<Map[Name]>, TransitionOptions]

type Transition = ReturnType<RouterService['transitionTo']>

/**
 * The router service, with the route names and the models of an app. A call with a name that is
 * not a route, too many models or too few models is a type error.
 *
 * The arguments are a type parameter (`Args`), so TypeScript does not check an object literal
 * for excess properties: `{ id: 1, title: 'x' }` is a model object.
 *
 * Ember can fill missing models from the current route. The typed router does not permit it:
 * give each model, so that the call does not depend on the current route.
 */
export interface TypedRouter<Map extends RouteModelMap<Map>> {
  /** The router service, for the calls that the typed router does not have (a URL, for example). */
  readonly service: RouterService
  /** `router.transitionTo(name, ...models, options?)`. */
  transitionTo<Name extends keyof Map & string, Args extends RouteArgs<Map, Name>>(
    name: Name,
    ...args: Args
  ): Transition
  /** `router.replaceWith(name, ...models, options?)`. */
  replaceWith<Name extends keyof Map & string, Args extends RouteArgs<Map, Name>>(
    name: Name,
    ...args: Args
  ): Transition
  /** `router.urlFor(name, ...models, options?)`. */
  urlFor<Name extends keyof Map & string, Args extends RouteArgs<Map, Name>>(
    name: Name,
    ...args: Args
  ): string
  /**
   * `router.isActive(name, ...models, options?)`. With no models, any model of the route is
   * active.
   */
  isActive<
    Name extends keyof Map & string,
    Args extends [] | [TransitionOptions] | RouteArgs<Map, Name>,
  >(
    name: Name,
    ...args: Args
  ): boolean
}

// The arguments of the router service. Its types take a name and any values after it.
const call = (name: string, args: readonly unknown[]): [string, ...unknown[]] => [name, ...args]

/**
 * Wraps the router service with the route map of the app: `typedRouter<RouteModels>(router)`.
 * Give the map: without it, no name is a route, so each call is a type error.
 */
export function typedRouter<Map extends RouteModelMap<Map> = Record<never, never>>(
  router: RouterService,
): TypedRouter<Map> {
  return {
    service: router,
    transitionTo: (name, ...args) => router.transitionTo(...call(name, args)),
    replaceWith: (name, ...args) => router.replaceWith(...call(name, args)),
    urlFor: (name, ...args) => router.urlFor(...call(name, args)),
    isActive: (name, ...args) => router.isActive(...call(name, args)),
  }
}
