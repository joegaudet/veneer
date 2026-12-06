// The Ember app of the typed routing demo. The sidecar renders it. Each route shows real values:
// the query params of the package, the same param in stock Ember, and the links of the typed
// router. The templates use the runtime compiler, as the other demos do.
import Application from '@ember/application'
import Controller from '@ember/controller'
import { getOwner } from '@ember/owner'
import Route from '@ember/routing/route'
import { template } from '@ember/template-compiler/runtime'
import { routeQueryParams } from '@veneer-ts/query-params'
import { typedRouter } from '@veneer-ts/router'
import { catalogParams } from './params.mjs'
import Router from './router.mjs'

/** A row for each value: its name, the value as JSON, and its type. */
const rows = values =>
  Object.entries(values).map(([name, value]) => ({
    name,
    // JSON writes NaN as null: show the real value.
    json: Number.isNaN(value) ? 'NaN' : JSON.stringify(value),
    type: Array.isArray(value) ? 'array' : typeof value,
  }))

// With the package: the route parses the raw params with the codecs of the definition.
class CatalogRoute extends Route {
  queryParams = routeQueryParams(catalogParams)
  model(params) {
    return rows(catalogParams.parse(params))
  }
}

// Stock Ember: the controller declares the param, and Ember takes its type from the default
// (https://guides.emberjs.com/release/routing/query-params/).
class StockController extends Controller {
  queryParams = ['page']
  page = 1
}
class StockRoute extends Route {
  model(params) {
    return rows({ page: params.page })
  }
}

// The URLs of the typed router: it calls urlFor of the router service of Ember.
class LinksRoute extends Route {
  model() {
    const routes = typedRouter(getOwner(this).lookup('service:router'))
    return [
      { call: "routes.urlFor('archive', 2026, 12)", url: routes.urlFor('archive', 2026, 12) },
      { call: "routes.urlFor('post.comment', 42, 7)", url: routes.urlFor('post.comment', 42, 7) },
    ]
  }
}

class Resolver {
  static create() {
    return new this()
  }
  resolve() {
    return undefined
  }
}

const VALUES =
  '<table class="values"><tbody>{{#each @model as |row|}}' +
  '<tr><th>{{row.name}}</th><td><code>{{row.json}}</code></td><td>{{row.type}}</td></tr>' +
  '{{/each}}</tbody></table>'

export function createApp() {
  const app = Application.create({ autoboot: false, Resolver })
  app.register('router:main', Router)
  app.register('route:catalog', CatalogRoute)
  app.register('route:stock', StockRoute)
  app.register('controller:stock', StockController)
  app.register('route:links', LinksRoute)
  app.register('template:application', template('{{outlet}}'))
  app.register('template:catalog', template(VALUES))
  app.register('template:stock', template(VALUES))
  app.register(
    'template:links',
    template(
      '<ul class="links">{{#each @model as |link|}}' +
        '<li><code>{{link.call}}</code> gives <a href={{link.url}}>{{link.url}}</a></li>' +
        '{{/each}}</ul>',
    ),
  )
  return app
}
