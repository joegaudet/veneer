// The typed router in a real Ember app in Node: each call goes to the router service, and the
// app goes to the URL.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { typedRouter, type TypedRouter } from '@veneer-ts/router'
import type { RouteModels } from './fixtures/blog/veneer-routes'
import { bootBlog, type BlogApp } from './fixtures/blog/app'

let blog: BlogApp
let routes: TypedRouter<RouteModels>
beforeEach(async () => {
  blog = await bootBlog()
  routes = typedRouter<RouteModels>(blog.router)
})
afterEach(() => blog.destroy())

describe('typedRouter in an Ember app', () => {
  it('starts at the index route', () => {
    expect(blog.router.currentURL).toBe('/')
    expect(routes.service).toBe(blog.router)
  })

  it('goes to a route with transitionTo, and the URL changes', async () => {
    await routes.transitionTo('post', 7)
    expect(blog.router.currentURL).toBe('/posts/7')
    expect(blog.router.currentRouteName).toBe('post.index')
    await routes.transitionTo('post.comment', 7, 3)
    expect(blog.router.currentURL).toBe('/posts/7/comments/3')
    await routes.transitionTo('users')
    expect(blog.router.currentURL).toBe('/admin/users')
  })

  it('goes to a route with a model object', async () => {
    await routes.transitionTo('archive', { year: '2026', month: '12' })
    expect(blog.router.currentURL).toBe('/archive/2026/12')
    expect(blog.router.currentRouteName).toBe('archive')
  })

  it('goes to a route with query params (the about controller has the query param "tab")', async () => {
    await routes.transitionTo('about', { queryParams: { tab: 'team' } })
    expect(blog.router.currentURL).toBe('/about?tab=team')
  })

  it('replaces the URL with replaceWith', async () => {
    await routes.transitionTo('about')
    await routes.replaceWith('post', '42')
    expect(blog.router.currentURL).toBe('/posts/42')
  })

  it('tells the active route with isActive', async () => {
    await routes.transitionTo('post', 7)
    expect(routes.isActive('post')).toBe(true)
    expect(routes.isActive('post', 7)).toBe(true)
    expect(routes.isActive('post', 8)).toBe(false)
    expect(routes.isActive('post.index', '7')).toBe(true)
    expect(routes.isActive('about')).toBe(false)
  })

  it('rejects too many models in isActive, in the types and in Ember', async () => {
    await routes.transitionTo('post', 7)
    // @ts-expect-error post has one dynamic segment.
    expect(() => routes.isActive('post', 7, 8)).toThrow('More context objects were passed')
  })
})
