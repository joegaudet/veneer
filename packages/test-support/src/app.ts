import Application from '@ember/application'
import EmberRouter from '@ember/routing/router'
import type { Render } from '@veneer-ts/ssr'
import { createEmberRenderer } from '@veneer-ts/ssr/ember'

/** The callback of `Router.map`: `function () { this.route('post', { path: '/posts/:id' }) }`. */
export type RouteMapCallback = Parameters<typeof EmberRouter.map>[0]

export interface SsrTestAppOptions {
  /** The route map of the app. Without it, the app has only the index route. */
  map?: RouteMapCallback
  /**
   * What the app registers, by full name: `{ 'route:post': PostRoute, 'template:post': ... }`.
   * A resolver finds nothing else, so register each route, template, controller and service
   * that the test needs. Ember makes a default route and controller for a route without one.
   */
  registry?: Readonly<Record<`${string}:${string}`, object>>
}

/** A resolver that resolves nothing: the app has only what `registry` gives. */
class Resolver {
  static create() {
    return new this()
  }
  resolve() {
    return undefined
  }
}

/**
 * Makes a small Ember app for a route-level test, and gives its server renderer
 * (`createEmberRenderer` of `@veneer-ts/ssr/ember`). The router uses the location "none".
 * Give the requests with `renderRequest()`.
 */
export function ssrTestApp(options: SsrTestAppOptions = {}): Render {
  class Router extends EmberRouter {
    override location = 'none'
    override rootURL = '/'
  }
  if (options.map) Router.map(options.map)
  return createEmberRenderer({
    app: () => {
      // The types of Application.create do not take a Resolver class without the full API.
      const app = Application.create({ autoboot: false, Resolver } as object) as Application
      app.register('router:main', Router)
      for (const [name, value] of Object.entries(options.registry ?? {})) {
        app.register(name as `${string}:${string}`, value)
      }
      return app
    },
  })
}
