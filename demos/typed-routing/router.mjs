// The router of the typed routing demo. The sidecar renders it, and veneer-routes reads this
// file at build time to write the route types (veneer-routes.d.ts).
import EmberRouter from '@ember/routing/router'

export default class Router extends EmberRouter {
  location = 'none'
  rootURL = '/'
}

Router.map(function () {
  this.route('catalog', { path: '/routing/catalog' })
  this.route('stock', { path: '/routing/stock' })
  this.route('links', { path: '/routing/links' })
  this.route('post', { path: '/routing/posts/:post_id' }, function () {
    this.route('comment', { path: '/comments/:comment_id' })
  })
  this.route('archive', { path: '/routing/archive/:year/:month' })
})
