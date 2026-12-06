// A JavaScript router with deep nesting, explicit index routes, an empty path and two map calls.
import EmberRouter from '@ember/routing/router'

export default class Router extends EmberRouter {
  location = 'none'
}

Router.map(function () {
  this.route('home', { path: '/' })
  this.route('settings', function () {
    this.route('index', { path: '/general' })
    this.route('profile', { path: '' })
    this.route('team', { path: '/teams/:team_id' }, function () {
      this.route('member', { path: '/members/:member_id' }, function () {
        this.route('edit')
      })
    })
  })
  this.route(`help`)
  this.route('docs', function () {
    this.route('index', { path: '/intro' })
  })
})

Router.map(function () {
  this.route('files', { path: '/files/*path' })
})
