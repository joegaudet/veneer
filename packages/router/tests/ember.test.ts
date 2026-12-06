import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import Application from '@ember/application'
import type EmberRouter from '@ember/routing/router'
import type RouterService from '@ember/routing/router-service'
import { parseRouter } from '@veneer-ts/router'
import BlogRouter from './fixtures/blog/router'
import NestedRouter from './fixtures/routers/nested.mjs'
import ClassicRouter from './fixtures/routers/classic.mjs'

// The oracle: each fixture runs in a real Ember app in Node, and the parser reads the same file.
// The names and the URLs must be the same.
const fixtures: [name: string, file: string, router: typeof EmberRouter][] = [
  ['blog', './fixtures/blog/router.ts', BlogRouter],
  ['nested', './fixtures/routers/nested.mjs', NestedRouter],
  ['classic', './fixtures/routers/classic.mjs', ClassicRouter],
]

interface Owner {
  lookup(name: string): unknown
}

/** The routes of the Ember router: each name, and the URL that `urlFor` gives for it. */
async function emberRoutes(Router: typeof EmberRouter, moduleBasedResolver: boolean) {
  // `_hasModuleBasedResolver` in @ember/routing/router.js reads `moduleBasedResolver` on the
  // resolver. ember-resolver sets it.
  class Resolver {
    moduleBasedResolver = moduleBasedResolver
    static create() {
      return new this()
    }
    resolve() {
      return undefined
    }
  }
  const app = Application.create({ autoboot: false, Resolver } as object) as Application
  app.register('router:main', Router)
  await app.boot()
  const instance = app.buildInstance()
  await instance.boot({ isBrowser: false, shouldRender: false })
  const owner = instance as unknown as Owner
  const router = owner.lookup('router:main') as EmberRouter
  router.setupRouter()
  // route-recognizer keeps a name for each route that `generate` and `hasRoute` know:
  // ember-source/dist/dev/packages/route-recognizer/index.js, `this.names[name] = ...`.
  // `names` is private in the types of route-recognizer.
  const recognizer = router._routerMicrolib.recognizer as unknown as {
    names: Record<string, { segments: { type: number; value: string }[] }>
  }
  const service = owner.lookup('service:router') as RouterService
  const routes = Object.entries(recognizer.names).map(([name, { segments }]) => {
    // A dynamic segment (type 1) and a star segment (type 2) get their own pattern as the id,
    // so `urlFor` gives the URL pattern back: `/posts/:post_id`.
    const ids = segments.flatMap(segment =>
      segment.type === 1 ? [`:${segment.value}`] : segment.type === 2 ? [`*${segment.value}`] : [],
    )
    return { name, url: service.urlFor(name, ...ids) }
  })
  instance.destroy()
  app.destroy()
  return routes.sort((a, b) => (a.name < b.name ? -1 : 1))
}

describe('parseRouter agrees with the Ember router', () => {
  for (const [name, file, Router] of fixtures) {
    for (const moduleBasedResolver of [false, true]) {
      it(`${name}, ${moduleBasedResolver ? 'with' : 'without'} a module-based resolver`, async () => {
        const source = readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8')
        const parsed = parseRouter(source, {
          filename: file,
          enableLoadingSubstates: moduleBasedResolver,
        })
        expect(parsed.warnings).toEqual([])
        const ember = await emberRoutes(Router, moduleBasedResolver)
        expect(parsed.routes.map(route => ({ name: route.name, url: route.url }))).toEqual(ember)
      })
    }
  }

  it('gives the URLs and the models of the nested fixture', () => {
    const file = new URL('./fixtures/routers/nested.mjs', import.meta.url)
    const parsed = parseRouter(readFileSync(file, 'utf8'), { filename: file.pathname })
    const pick = (route: string) => parsed.routes.find(entry => entry.name === route)
    // Two children make the name "settings": the index route ("/general") and the route with
    // the path "". The last one wins, as in router_js.
    expect(pick('settings')).toMatchObject({ url: '/settings', models: [] })
    expect(pick('settings.team.member.edit')).toMatchObject({
      url: '/settings/teams/:team_id/members/:member_id/edit',
      models: [['team_id'], ['member_id']],
    })
    expect(pick('files')).toMatchObject({ url: '/files/*path', models: [['path']] })
    expect(pick('application')).toMatchObject({ url: '/' })
  })
})
