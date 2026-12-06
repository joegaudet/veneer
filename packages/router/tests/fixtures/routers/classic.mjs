// A classic router: EmberRouter.extend, and an explicit index route with its own path.
import EmberRouter from '@ember/routing/router'

const Router = EmberRouter.extend({ location: 'none' })

Router.map(function () {
  this.route('index', { path: '/start' })
  this.route('about', { path: '/about-us' })
  this.route('photo', { path: '/photos/:photo_id/:size' })
})

export default Router
