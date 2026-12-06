// A small Ember app in plain JS, with templates that the runtime compiler compiles. The CLI test
// and the benchmark run it in Node with no bundle: `veneer-sidecar tests/fixtures/blog-app.mjs`.
// It also has one island, `PostCard`, for the tests of the Rails and Django hosts.
import Application from '@ember/application'
import EmberRouter from '@ember/routing/router'
import Route from '@ember/routing/route'
import { getOwner } from '@ember/owner'
import Component from '@glimmer/component'
import { template } from '@ember/template-compiler/runtime'
import { createEmberRenderer, createIslandRenderer } from '../../dist/ember.js'

class Router extends EmberRouter {
  location = 'none'
  rootURL = '/'
}
Router.map(function () {
  this.route('post', { path: '/posts/:id' })
  this.route('broken')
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

// The island: `{ "post": { "title": "…", "tags": [...] } }` renders
// <article class="post-card"><h2>TITLE</h2><ul class="tags"><li>TAG</li>…</ul></article>
class PostCard extends Component {
  static {
    template(
      '<article class="post-card"><h2>{{@post.title}}</h2><Tags @tags={{@post.tags}} /></article>',
      {
        component: this,
        scope: () => ({ Tags }),
      },
    )
  }
}

// A route whose template throws: the sidecar answers 500 and keeps running.
class Broken extends Component {
  static {
    template('<p>{{this.value}}</p>', { component: this })
  }
  get value() {
    throw new Error('the render failed')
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
  app.register('template:broken', template('<Broken />', { scope: () => ({ Broken }) }))
  app.register(
    'template:post',
    template('<article><h1>{{@model.title}}</h1><Tags @tags={{@model.tags}} /></article>', {
      scope: () => ({ Tags }),
    }),
  )
  return app
}

export const render = createEmberRenderer({ app: createApp })
export const renderIsland = createIslandRenderer({ islands: { PostCard }, app: createApp })
