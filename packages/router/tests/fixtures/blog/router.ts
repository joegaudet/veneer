// The router of a small blog app. The tests parse this file and also run it in Ember.
import EmberRouter from '@ember/routing/router'

export default class Router extends EmberRouter {
  override location = 'none'
  override rootURL = '/'
}

Router.map(function () {
  this.route('about')
  this.route('posts', function () {
    this.route('new')
  })
  this.route('post', { path: '/posts/:post_id' }, function () {
    this.route('comment', { path: '/comments/:comment_id' })
  })
  this.route('archive', { path: '/archive/:year/:month' })
  this.route('admin', function () {
    this.route('users', { resetNamespace: true })
  })
  this.route('missing', { path: '/*path' })
})
