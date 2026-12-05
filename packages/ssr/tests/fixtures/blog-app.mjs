// A small Ember app in plain JS, with templates that the runtime compiler compiles. The CLI test
// and the benchmark run it in Node with no bundle: `veneer-sidecar tests/fixtures/blog-app.mjs`.
import Application from '@ember/application'
import EmberRouter from '@ember/routing/router'
import Route from '@ember/routing/route'
import { getOwner } from '@ember/owner'
import Component from '@glimmer/component'
import { template } from '@ember/template-compiler/runtime'
import { createEmberRenderer } from '../../dist/ember.js'

class Router extends EmberRouter {
  location = 'none'
  rootURL = '/'
}
Router.map(function () {
  this.route('post', { path: '/posts/:id' })
})

class PostRoute extends Route {
  model(params) {
    const { props } = getOwner(this).lookup('veneer:request')
    return props.post ?? { id: params.id, title: `Post ${params.id}`, tags: ['ember'] }
  }
}

class Tags extends Component {
  static {
    template('<ul class="tags">{{#each @tags as |tag|}}<li>{{tag}}</li>{{/each}}</ul>', {
      component: this,
    })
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
  app.register('route:post', PostRoute)
  app.register('template:application', template('<main>{{outlet}}</main>'))
  app.register('template:index', template('<h1>Blog</h1>'))
  app.register(
    'template:post',
    template('<article><h1>{{@model.title}}</h1><Tags @tags={{@model.tags}} /></article>', {
      scope: () => ({ Tags }),
    }),
  )
  return app
}

export const render = createEmberRenderer({ app: createApp })
