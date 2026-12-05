// The quirk list of the README. Each `describe` shows one quirk of the stock Ember router
// (ember-source 7.4.2), and then the same case with the package.
import { describe, expect, it } from 'vitest'
import Application from '@ember/application'
import EmberRouter from '@ember/routing/router'
import Route from '@ember/routing/route'
import Controller from '@ember/controller'
import type RouterService from '@ember/routing/router-service'
import { createDocument } from 'simple-dom'
import {
  boolean,
  date,
  defineQueryParams,
  integer,
  list,
  queryParamsFor,
  routeQueryParams,
  string,
} from '@veneer-ts/query-params'

class Router extends EmberRouter {
  override location = 'none'
  override rootURL = '/'
}
Router.map(function () {
  this.route('search')
  this.route('about')
  this.route('post', { path: '/posts/:id' })
})

class Resolver {
  static create() {
    return new this()
  }
  resolve() {
    return undefined
  }
}

const searchParams = defineQueryParams({
  q: string,
  page: integer.default(1),
  open: boolean.default(false),
  tags: list(string).default([]),
  from: date,
})

// A stock controller declaration: Ember takes the type of each param from its default.
// https://guides.emberjs.com/release/routing/query-params/
class StockController extends Controller {
  override queryParams = ['page', 'open', 'tags', 'from']
  page = 1
  open = false
  tags: string[] = []
  from = new Date(Date.UTC(2026, 0, 1))
}

type Setup = 'none' | 'stock' | 'package'

async function boot(setup: Setup) {
  const models: Record<string, unknown>[] = []
  class SearchRoute extends Route {
    override model(params: Record<string, unknown>) {
      models.push({ ...params })
      return params
    }
  }
  class PackageRoute extends SearchRoute {
    override queryParams = routeQueryParams(searchParams)
  }
  class PostRoute extends Route {
    override queryParams = setup === 'package' ? routeQueryParams(searchParams) : { page: {} }
  }

  const app = Application.create({ autoboot: false, Resolver } as object) as Application
  app.register('router:main', Router)
  app.register('route:search', setup === 'package' ? PackageRoute : SearchRoute)
  app.register('route:post', PostRoute)
  if (setup === 'stock') app.register('controller:search', StockController)
  await app.boot()

  const instance = app.buildInstance()
  const document = createDocument()
  await instance.boot({
    isBrowser: false,
    document: document as unknown as Document,
    rootElement: document.body,
    shouldRender: false,
  })
  const router = instance.lookup('service:router') as RouterService
  return { instance, router, models }
}

// A change of query params only does not run the model hook again, so each URL gets a new app.
async function modelsOf(setup: Setup, urls: string[]) {
  const models: Record<string, unknown>[] = []
  for (const url of urls) {
    const app = await boot(setup)
    await app.instance.visit(url)
    models.push(...app.models)
  }
  return models
}

describe('Quirk 1: Ember drops each query param that no route or controller declares', () => {
  it('stock: the URL loses the param, but currentRoute.queryParams has it', async () => {
    const { instance, router, models } = await boot('none')
    await instance.visit('/search?page=2&extra=x')
    // The model hook gets no query params.
    expect(models).toEqual([{}])
    await router.transitionTo({ queryParams: { page: '3' } })
    expect(router.currentURL).toBe('/search')
    expect(router.currentRoute?.queryParams).toEqual({ page: '3' })
  })

  it('package: routeQueryParams(definition) declares each key on the route', async () => {
    const { instance, router, models } = await boot('package')
    await instance.visit('/search?page=2&extra=x')
    expect(searchParams.parse(models[0]!)).toMatchObject({ page: 2 })
    await queryParamsFor(router, searchParams).update({ page: 3 })
    expect(router.currentURL).toBe('/search?page=3')
    // A param that the definition does not have still goes out of the URL.
    expect(router.currentURL).not.toContain('extra')
  })
})

describe('Quirk 2: the type of a value comes from the default on the controller', () => {
  const urls = ['/search?page=abc', '/search?page=', '/search?page=0x10&open=1']

  it('stock: "abc" is NaN, "" is 0, "0x10" is 16, and "1" is false', async () => {
    const models = await modelsOf('stock', urls)
    expect(models.map(model => [model['page'], model['open']])).toEqual([
      [Number.NaN, false],
      [0, false],
      [16, false],
    ])
  })

  it('stock: with no default, each value is a string', async () => {
    const { instance, router } = await boot('none')
    await instance.visit('/search?page=2&open=true')
    expect(router.currentRoute?.queryParams).toEqual({ page: '2', open: 'true' })
  })

  it('package: each codec rejects a bad value and gives the default', async () => {
    const models = await modelsOf('package', urls)
    expect(models.map(model => searchParams.parse(model))).toMatchObject([
      { page: 1, open: false },
      { page: 1, open: false },
      { page: 1, open: true },
    ])
  })
})

describe('Quirk 3: an array param is JSON in the URL, and a bad value throws', () => {
  it('stock: the URL has encoded JSON', async () => {
    const { instance, router } = await boot('stock')
    await instance.visit('/search')
    await router.transitionTo({ queryParams: { tags: ['x', 'y'] } })
    expect(router.currentURL).toBe('/search?tags=%5B%22x%22%2C%22y%22%5D')
  })

  it('stock: a URL with "tags=x,y" stops the transition with a SyntaxError', async () => {
    const { instance } = await boot('stock')
    await expect(instance.visit('/search?tags=x,y')).rejects.toThrow(SyntaxError)
    await expect(instance.visit('/search?tags[]=x&tags[]=y')).rejects.toThrow(SyntaxError)
  })

  it('package: list(codec) writes commas, and reads each form', async () => {
    const { instance, router } = await boot('package')
    await instance.visit('/search?tags=x,y')
    const search = queryParamsFor(router, searchParams)
    expect(search.values.tags).toEqual(['x', 'y'])
    await search.update({ tags: ['x', 'y', 'z'] })
    expect(router.currentURL).toBe('/search?tags=x%2Cy%2Cz')
    await instance.visit('/search?tags=%5B%22x%22%5D')
    expect(search.values.tags).toEqual(['["x"]'])
  })
})

describe('Quirk 4: a Date default goes into the URL as a long local string', () => {
  it('stock: String(date) is in the URL, and a visit gives a string, not a Date', async () => {
    const { instance, router } = await boot('stock')
    await instance.visit('/search')
    const june = new Date(Date.UTC(2026, 5, 1))
    await router.transitionTo({ queryParams: { from: june } })
    expect(router.currentURL).toBe(`/search?from=${encodeURIComponent(String(june))}`)
    const [model] = await modelsOf('stock', ['/search?from=2026-06-01'])
    expect(model?.['from']).toBe('2026-06-01')
  })

  it('package: date writes yyyy-mm-dd and reads a Date', async () => {
    const { instance, router } = await boot('package')
    await instance.visit('/search')
    const search = queryParamsFor(router, searchParams)
    await search.update({ from: new Date('2026-06-01') })
    expect(router.currentURL).toBe('/search?from=2026-06-01')
    expect(search.values.from).toEqual(new Date(Date.UTC(2026, 5, 1)))
  })
})

describe('Quirk 5: a param is sticky: Ember brings back its last value', () => {
  it('stock: back on the route, the old value comes back', async () => {
    const { instance, router } = await boot('stock')
    await instance.visit('/search?page=3')
    await router.transitionTo('about')
    await router.transitionTo('search')
    expect(router.currentURL).toBe('/search?page=3')
  })

  it('stock: each model keeps its own value', async () => {
    const { instance, router } = await boot('stock')
    await instance.visit('/posts/1?page=2')
    await router.transitionTo('post', '2')
    expect(router.currentURL).toBe('/posts/2')
    await router.transitionTo('post', '1')
    expect(router.currentURL).toBe('/posts/1?page=2')
  })

  it('package: toRouter(values) sets each key, so no old value comes back', async () => {
    const { instance, router } = await boot('package')
    await instance.visit('/posts/1?page=2')
    await router.transitionTo('post', '2')
    await router.transitionTo('post', '1', { queryParams: searchParams.toRouter({}) })
    expect(router.currentURL).toBe('/posts/1')
    await router.transitionTo('post', '1', { queryParams: searchParams.toRouter({ page: 4 }) })
    expect(router.currentURL).toBe('/posts/1?page=4')
  })
})

describe('Quirk 6: urlFor does not write the URL that transitionTo writes', () => {
  it('stock: the link and the URL after the transition are not the same', async () => {
    const { instance, router } = await boot('stock')
    await instance.visit('/about')
    expect(router.urlFor('search', { queryParams: { page: 1 } })).toBe('/search?page=1')
    await router.transitionTo('search', { queryParams: { page: 1 } })
    expect(router.currentURL).toBe('/search')
    // currentRoute.queryParams has each default as a serialized string.
    expect(router.currentRoute?.queryParams).toMatchObject({ page: '1', tags: '[]' })
  })

  it('stock: urlFor writes an array as tags[]=x&tags[]=y, and the route cannot read it', async () => {
    const { instance, router } = await boot('stock')
    await instance.visit('/about')
    const url = router.urlFor('search', { queryParams: { tags: ['x', 'y'] } })
    expect(url).toBe('/search?tags[]=x&tags[]=y')
    await expect(instance.visit(url)).rejects.toThrow(SyntaxError)
  })

  it('package: urlFor and the transition write the same list', async () => {
    const { instance, router } = await boot('package')
    await instance.visit('/about')
    const queryParams = searchParams.toRouter({ tags: ['x', 'y'] })
    const url = router.urlFor('search', { queryParams })
    expect(url).toBe('/search?tags=x%2Cy')
    await router.transitionTo('search', { queryParams })
    expect(router.currentURL).toBe(url)
    expect(queryParamsFor(router, searchParams).values.tags).toEqual(['x', 'y'])
  })

  it('package: toRouter(values) gives undefined for a default', async () => {
    const { instance, router } = await boot('package')
    await instance.visit('/about')
    const queryParams = searchParams.toRouter({ page: 1 })
    expect(router.urlFor('search', { queryParams })).toBe('/search')
    await router.transitionTo('search', { queryParams })
    expect(router.currentURL).toBe('/search')
    expect(queryParamsFor(router, searchParams).values.page).toBe(1)
  })
})

describe('Not fixed: the URL parser of Ember', () => {
  it('reads a key with no value as "true", and "+" as a space', async () => {
    const { instance, router } = await boot('package')
    await instance.visit('/search?q&open')
    expect(queryParamsFor(router, searchParams).values).toMatchObject({ q: 'true', open: true })
    await instance.visit('/search?q=a+b')
    expect(queryParamsFor(router, searchParams).values.q).toBe('a b')
  })
})
