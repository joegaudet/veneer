// The type test of typedRouter. `tsc -p tsconfig.tools.json` checks this file: each
// `@ts-expect-error` line must be a type error, and each other line must not be one. Vitest runs
// the same calls on the router of a real Ember app, so each type error is also an error of Ember.
import { afterAll, beforeAll, describe, expect, expectTypeOf, it } from 'vitest'
import { typedRouter, type RouteArgs, type TypedRouter } from '@veneer-ts/router'
import type { RouteModels, RouteName, RouteParams } from './fixtures/blog/veneer-routes'
import { bootBlog, type BlogApp } from './fixtures/blog/app'

let blog: BlogApp
let routes: TypedRouter<RouteModels>
beforeAll(async () => {
  blog = await bootBlog()
  routes = typedRouter<RouteModels>(blog.router)
})
afterAll(() => blog.destroy())

describe('typedRouter: calls that type-check', () => {
  it('takes no model for a route without dynamic segments', () => {
    expect(routes.urlFor('about')).toBe('/about')
    expect(routes.urlFor('users')).toBe('/admin/users')
    expect(routes.urlFor('admin')).toBe('/admin')
  })

  it('takes an id or a model object for each route with dynamic segments', () => {
    expect(routes.urlFor('post', 7)).toBe('/posts/7')
    expect(routes.urlFor('post', '7')).toBe('/posts/7')
    expect(routes.urlFor('post', { id: '7', title: 'Seven' })).toBe('/posts/7')
    expect(routes.urlFor('post.comment', 1, 2)).toBe('/posts/1/comments/2')
    expect(routes.urlFor('post.comment', { id: 1 }, '2')).toBe('/posts/1/comments/2')
    expect(routes.urlFor('missing', 'a/b')).toBe('/a/b')
  })

  it('takes one model object, or one id for each segment, for a route with two segments', () => {
    expect(routes.urlFor('archive', 2026, 12)).toBe('/archive/2026/12')
    expect(routes.urlFor('archive', { year: 2026, month: 12 })).toBe('/archive/2026/12')
  })

  it('takes the query params as the last argument', () => {
    expect(routes.urlFor('post', 7, { queryParams: { sort: 'new' } })).toBe('/posts/7?sort=new')
    expect(routes.urlFor('about', { queryParams: { tab: 'team' } })).toBe('/about?tab=team')
  })

  it('takes no model in isActive: then any model of the route is active', () => {
    expect(routes.isActive('index')).toBe(true)
    expect(routes.isActive('post')).toBe(false)
    expect(routes.isActive('post', 7)).toBe(false)
    expect(routes.isActive('post', { queryParams: { sort: 'new' } })).toBe(false)
  })

  it('gives the types of the generated file', () => {
    expectTypeOf(routes.urlFor('about')).toEqualTypeOf<string>()
    expectTypeOf(routes.isActive('about')).toEqualTypeOf<boolean>()
    expectTypeOf<RouteArgs<RouteModels, 'about'>>().toEqualTypeOf<
      [] | [{ queryParams: Record<string, unknown> }]
    >()
    expectTypeOf<RouteParams['post.comment']>().toEqualTypeOf<{ comment_id: string }>()
    expectTypeOf<'post.comment'>().toExtend<RouteName>()
    expectTypeOf<'loading'>().not.toExtend<RouteName>()
  })
})

describe('typedRouter: calls that Ember rejects are type errors', () => {
  it('rejects a name that is not a route', () => {
    // @ts-expect-error 'nope' is not a route.
    expect(() => routes.urlFor('nope')).toThrow('There is no route named nope')
    // @ts-expect-error 'nope' is not a route.
    expect(() => routes.transitionTo('nope')).toThrow('The route nope was not found')
  })

  it('rejects a model that the route does not take', () => {
    // @ts-expect-error about has no dynamic segment.
    expect(() => routes.urlFor('about', 1)).toThrow('More context objects were passed')
    // @ts-expect-error post has one dynamic segment.
    expect(() => routes.urlFor('post', 1, 2)).toThrow('More context objects were passed')
    // @ts-expect-error about has no dynamic segment.
    expect(() => routes.transitionTo('about', 1)).toThrow('More context objects were passed')
  })

  it('rejects a call without a model that the route needs', () => {
    // @ts-expect-error post needs a model.
    expect(() => routes.urlFor('post')).toThrow('You must provide param `post_id`')
    // @ts-expect-error post.comment needs two models.
    expect(() => routes.urlFor('post.comment', 1)).toThrow('You must provide param `post_id`')
    // @ts-expect-error archive needs one model object, or two ids.
    expect(() => routes.urlFor('archive', 2026)).toThrow('Missing params: year')
  })

  it('rejects query params in the place of a model, and null', () => {
    // @ts-expect-error Ember reads the last object with queryParams as the options, not a model.
    expect(() => routes.urlFor('post', { queryParams: {} })).toThrow('You must provide param')
    // @ts-expect-error null is not a model.
    expect(() => routes.urlFor('post', null)).toThrow('You must provide param')
  })

  it('rejects the router without the generated map', () => {
    const untyped = typedRouter(blog.router)
    // @ts-expect-error Without the map, no name is a route: give typedRouter<RouteModels>.
    expect(untyped.urlFor('about')).toBe('/about')
  })
})
