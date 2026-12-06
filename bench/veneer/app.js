// The Veneer variant of the benchmark blog: the shared route map, route templates and
// components (../shared), and two routes that read the props of the host.
//
// The app registers each factory, so the resolver finds nothing: the same pattern as the test
// app of @veneer-ts/ssr (packages/ssr/tests/fixtures/blog-app.mjs). The FastBoot variant looks
// up the same modules with ember-resolver. The registry keeps each factory after the first
// lookup, so this changes the boot, not the render of a request.
//
// `Application.create({ autoboot: false })`: ember-source 7.4.2,
// dist/prod/packages/@ember/application/index.js (`autoboot`, lines 305-335).
import Application from '@ember/application'
import EmberRouter from '@ember/routing/router'
import { map } from '../shared/route-map.js'
import AboutTemplate from '../shared/templates/about.gjs'
import ApplicationTemplate from '../shared/templates/application.gjs'
import PostTemplate from '../shared/templates/post.gjs'
import PostsTemplate from '../shared/templates/posts.gjs'
import PostRoute from './routes/post.js'
import PostsRoute from './routes/posts.js'

// `location = 'none'`: the server has no browser history. FastBoot uses its own `none`
// location (ember-cli-fastboot 6.0.0, addon/locations/none.js).
class Router extends EmberRouter {
  location = 'none'
  rootURL = '/'
}
Router.map(map)

class Resolver {
  static create() {
    return new this()
  }
  resolve() {
    return undefined
  }
}

export function createApp() {
  const app = Application.create({ autoboot: false, Resolver })
  app.register('router:main', Router)
  app.register('route:posts', PostsRoute)
  app.register('route:post', PostRoute)
  app.register('template:application', ApplicationTemplate)
  app.register('template:about', AboutTemplate)
  app.register('template:posts', PostsTemplate)
  app.register('template:post', PostTemplate)
  return app
}
