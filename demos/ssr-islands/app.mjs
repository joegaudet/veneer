// The Ember app of the SSR demo. The sidecar renders it in Node (steps 1, 2 and 4), and the browser
// boots the same module in step 4. The templates use the runtime compiler, as the tests of
// @veneer-ts/ember do, so the demo needs no ember-cli build.
import Application from '@ember/application'
import { getOwner } from '@ember/owner'
import Route from '@ember/routing/route'
import EmberRouter from '@ember/routing/router'
import { template } from '@ember/template-compiler/runtime'
import { Head } from '@veneer-ts/ember'
import VeneerService from '@veneer-ts/ember/services/veneer'
import { PostLikes } from './islands.mjs'
import { navFor } from '../nav.mjs'

// The server boots with `isBrowser: false`, so Ember uses the 'none' location there.
class Router extends EmberRouter {
  location = 'history'
  // The renderer compares `getURL()` with the request URL, and `getURL()` leaves out the
  // rootURL: with a rootURL of '/ssr/', each render was a 302. So the path is in the route.
  rootURL = '/'
}
Router.map(function () {
  this.route('step', { path: '/ssr/:n' })
})

// The host gives the post as a prop: the route does not fetch it again.
class StepRoute extends Route {
  model() {
    return getOwner(this).lookup('service:veneer').props['post']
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

export function createApp() {
  const app = Application.create({ autoboot: false, Resolver })
  app.register('router:main', Router)
  app.register('service:veneer', VeneerService)
  app.register('route:step', StepRoute)
  app.register('template:application', template(`${navFor('ssr')}<main>{{outlet}}</main>`))
  app.register(
    'template:step',
    template(
      '<Head @title={{@model.title}} />' +
        '<article><h1>{{@model.title}}</h1><p>Posted on {{@model.date}}.</p>' +
        '<p>{{@model.comments}} comments · <PostLikes @likes={{0}} /></p></article>',
      { scope: () => ({ Head, PostLikes }) },
    ),
  )
  return app
}
