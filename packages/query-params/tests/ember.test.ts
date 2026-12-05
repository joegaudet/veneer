import { describe, expect, it } from 'vitest'
import Application from '@ember/application'
import EmberRouter from '@ember/routing/router'
import Route from '@ember/routing/route'
import NoneLocation from '@ember/routing/none-location'
import type RouterService from '@ember/routing/router-service'
import Component from '@glimmer/component'
import { getOwner } from '@ember/owner'
import { renderSettled } from '@ember/renderer'
import { template } from '@ember/template-compiler/runtime'
import { createDocument } from 'simple-dom'
import {
  defineQueryParams,
  integer,
  list,
  oneOf,
  queryParamsFor,
  routeQueryParams,
  string,
  type QueryParamValues,
} from '@veneer-ts/query-params'

const searchParams = defineQueryParams({
  q: string,
  page: integer.default(1),
  sort: oneOf(['new', 'old']).default('new'),
  tags: list(string).default([]),
})
type Search = QueryParamValues<typeof searchParams>

// NoneLocation has no `replaceURL`, so the router pushes each URL. This location records each
// push and each replace. A custom location is public API:
// https://api.emberjs.com/ember/release/classes/Location
class RecordingLocation extends NoneLocation {
  changes: string[] = []
  override setURL(path: string) {
    this.changes.push(`push ${path}`)
    super.setURL(path)
  }
  replaceURL(path: string) {
    this.changes.push(`replace ${path}`)
    super.setURL(path)
  }
}

class Router extends EmberRouter {
  override location = 'recording'
  override rootURL = '/'
}
Router.map(function () {
  this.route('search')
  this.route('about')
})

class Resolver {
  static create() {
    return new this()
  }
  resolve() {
    return undefined
  }
}

// The tests run with no decorator transform, so they look the router service up. An app writes
// `@service declare router: RouterService`.
const routerOf = (object: object) => getOwner(object)!.lookup('service:router')

interface Options {
  refreshModel?: boolean
  replace?: boolean
  render?: boolean
}

async function boot(options: Options = {}) {
  const models: Search[] = []
  class SearchRoute extends Route {
    override queryParams = routeQueryParams(searchParams, {
      refreshModel: options.refreshModel ?? false,
      replace: options.replace ?? false,
    })
    override model(params: Record<string, unknown>) {
      const values = searchParams.parse(params)
      models.push(values)
      return values
    }
  }
  class Summary extends Component {
    static {
      template('<p>Page {{this.search.page}}, {{this.search.sort}}</p>', { component: this })
    }
    get search() {
      return queryParamsFor(routerOf(this), searchParams).values
    }
  }

  const app = Application.create({ autoboot: false, Resolver } as object) as Application
  app.register('router:main', Router)
  app.register('location:recording', RecordingLocation)
  app.register('route:search', SearchRoute)
  app.register('template:application', template('{{outlet}}'))
  app.register('template:search', template('<Summary />', { scope: () => ({ Summary }) }))
  await app.boot()

  const instance = app.buildInstance()
  const document = createDocument()
  await instance.boot({
    isBrowser: false,
    // Ember types the option as a DOM Document. In Node it is a SimpleDOM document.
    document: document as unknown as Document,
    rootElement: document.body,
    shouldRender: options.render ?? false,
    // With isBrowser: false, Ember uses the 'none' location unless the options name one.
    location: 'recording',
  })
  const router = instance.lookup('service:router') as RouterService
  // The router makes its location at the first visit.
  const location = () => router.location as RecordingLocation
  return { instance, router, location, models, body: document.body as unknown as TextNode }
}

interface TextNode {
  nodeType: number
  nodeValue: string | null
  firstChild: TextNode | null
  nextSibling: TextNode | null
}
const textOf = (node: TextNode): string => {
  if (node.nodeType === 3) return node.nodeValue ?? ''
  let text = ''
  for (let child = node.firstChild; child; child = child.nextSibling) text += textOf(child)
  return text
}

describe('routeQueryParams', () => {
  it('declares each key of the definition, with the options', () => {
    expect(routeQueryParams(searchParams)).toEqual({ q: {}, page: {}, sort: {}, tags: {} })
    const fresh = { refreshModel: true, replace: true }
    expect(routeQueryParams(searchParams, fresh)).toEqual({
      q: fresh,
      page: fresh,
      sort: fresh,
      tags: fresh,
    })
  })
})

describe('queryParamsFor in a real Ember app', () => {
  it('gives the typed values to the model hook and to the app', async () => {
    const { instance, router, models } = await boot()
    await instance.visit('/search?page=2&sort=old')
    const expected: Search = { q: undefined, page: 2, sort: 'old', tags: [] }
    expect(models).toEqual([expected])
    expect(queryParamsFor(router, searchParams).values).toEqual(expected)
  })

  it('gives the defaults for bad values, and does not throw', async () => {
    const { instance, router, models } = await boot()
    await instance.visit('/search?page=abc&sort=bogus&tags=')
    expect(models).toEqual([{ q: undefined, page: 1, sort: 'new', tags: [] }])
    expect(router.currentURL).toBe('/search?page=abc&sort=bogus&tags=')
  })

  it('reads a list in the forms a=1,2 and a[]=1&a[]=2', async () => {
    const { instance, router } = await boot()
    await instance.visit('/search?tags=x,y')
    expect(queryParamsFor(router, searchParams).values.tags).toEqual(['x', 'y'])
    await instance.visit('/search?tags[]=x&tags[]=y%2Cz')
    expect(queryParamsFor(router, searchParams).values.tags).toEqual(['x', 'y,z'])
  })

  it('updates a param in the URL, and keeps a default value out of the URL', async () => {
    const { instance, router, location } = await boot()
    await instance.visit('/search?page=2&sort=old')
    const search = queryParamsFor(router, searchParams)

    await search.update({ page: 3 })
    expect(router.currentURL).toBe('/search?page=3&sort=old')
    expect(search.values).toEqual({ q: undefined, page: 3, sort: 'old', tags: [] })

    await search.update({ page: 1 })
    expect(router.currentURL).toBe('/search?sort=old')

    await search.update({ sort: 'new', tags: ['a', 'b'], q: 'ember' })
    expect(router.currentURL).toBe('/search?q=ember&tags=a%2Cb')
    expect(search.values).toEqual({ q: 'ember', page: 1, sort: 'new', tags: ['a', 'b'] })

    await search.update({ q: undefined, tags: [] })
    expect(router.currentURL).toBe('/search')
    expect(location().changes.slice(-1)).toEqual(['push /search'])
  })

  it('removes a bad value from the URL at the next update', async () => {
    const { instance, router } = await boot()
    await instance.visit('/search?page=abc&sort=old')
    await queryParamsFor(router, searchParams).update({ sort: 'new' })
    expect(router.currentURL).toBe('/search')
  })

  it('replaces the history entry with { replace: true }', async () => {
    const { instance, router, location } = await boot()
    await instance.visit('/search')
    const search = queryParamsFor(router, searchParams)
    location().changes.length = 0
    await search.update({ page: 2 })
    await search.update({ page: 3 }, { replace: true })
    expect(location().changes).toEqual(['push /search?page=2', 'replace /search?page=3'])
  })

  it('replaces the history entry for each update with the replace option of the route', async () => {
    const { instance, router, location } = await boot({ replace: true })
    await instance.visit('/search')
    location().changes.length = 0
    await queryParamsFor(router, searchParams).update({ page: 2 })
    expect(location().changes).toEqual(['replace /search?page=2'])
  })

  it('runs the model hook again only with refreshModel', async () => {
    const still = await boot()
    await still.instance.visit('/search?page=2')
    await queryParamsFor(still.router, searchParams).update({ page: 3 })
    expect(still.models.map(model => model.page)).toEqual([2])

    const fresh = await boot({ refreshModel: true })
    await fresh.instance.visit('/search?page=2')
    await queryParamsFor(fresh.router, searchParams).update({ page: 3 })
    expect(fresh.models.map(model => model.page)).toEqual([2, 3])
  })

  it('renders the values again after an update', async () => {
    const { instance, router, body } = await boot({ render: true })
    await instance.visit('/search?page=2&sort=old')
    expect(textOf(body)).toBe('Page 2, old')
    await queryParamsFor(router, searchParams).update({ page: 5, sort: 'new' })
    await renderSettled()
    expect(textOf(body)).toBe('Page 5, new')
  })

  it('makes links and transitions to the route with no sticky values', async () => {
    const { instance, router } = await boot()
    await instance.visit('/search?page=3')
    await router.transitionTo('about')
    // Stock Ember brings back the last value of the param (a sticky value).
    await router.transitionTo('search')
    expect(router.currentURL).toBe('/search?page=3')

    await router.transitionTo('about')
    await router.transitionTo('search', { queryParams: searchParams.toRouter({ sort: 'old' }) })
    expect(router.currentURL).toBe('/search?sort=old')
    expect(router.urlFor('search', { queryParams: searchParams.toRouter({ page: 1 }) })).toBe(
      '/search',
    )
  })
})
