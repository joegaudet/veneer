// A small Ember app for the tests of the Node host adapters (Express, Fastify, Hono, NestJS and
// Next.js), as an app module would export it. `suite.ts` renders it in the same process with
// `createEmberRenderer`, and through an in-process sidecar with `createSidecarClient`.
import Application from '@ember/application'
import EmberRouter from '@ember/routing/router'
import Route from '@ember/routing/route'
import type Transition from '@ember/routing/transition'
import Component from '@glimmer/component'
import { template } from '@ember/template-compiler/runtime'
import { getOwner } from '@ember/owner'

class Router extends EmberRouter {
  override location = 'none'
  override rootURL = '/'
}
Router.map(function () {
  this.route('post', { path: '/posts/:id' })
  this.route('old-post', { path: '/p/:id' })
  this.route('form')
  this.route('broken')
  this.route('missing', { path: '/*path' })
})

/** The request of the render: `createEmberRenderer` registers it as `veneer:request`. */
interface VeneerRequest {
  headers: Record<string, string>
  props: Record<string, unknown>
  status: number
}

const lookup = <T>(object: object, name: string): T =>
  (getOwner(object) as unknown as { lookup(name: string): T }).lookup(name)

interface Post {
  title: string
  tags: string[]
}

class PostRoute extends Route {
  override model(params: { id: string }) {
    const request = lookup<VeneerRequest>(this, 'veneer:request')
    const post = (request.props['post'] as Post | undefined) ?? {
      title: `Post ${params.id}`,
      tags: [],
    }
    // The head of the page: the renderer serializes `document.head`. The document is the
    // `service:-document` of the instance: ember-source 7.4.2,
    // dist/dev/packages/@ember/application/instance.js (`registry.register('service:-document'`).
    const document = lookup<Document>(this, 'service:-document')
    const title = document.createElement('title')
    title.appendChild(document.createTextNode(post.title))
    document.head.appendChild(title)
    return { ...post, lang: request.headers['accept-language'] ?? 'none' }
  }
}

class OldPostRoute extends Route {
  override beforeModel(transition: Transition) {
    // https://api.emberjs.com/ember/release/classes/RouterService/methods/transitionTo
    const router = lookup<{ transitionTo(...args: unknown[]): void }>(this, 'service:router')
    router.transitionTo('post', transition.to?.params?.['id'] ?? '1')
  }
}

class MissingRoute extends Route {
  override model() {
    lookup<VeneerRequest>(this, 'veneer:request').status = 404
  }
}

class Tags extends Component<{ Args: { tags: string[] } }> {
  static {
    template('<ul class="tags">{{#each @tags as |tag|}}<li>{{tag}}</li>{{/each}}</ul>', {
      component: this,
    })
  }
}

/** The island: `{ post: { title, tags } }` renders a card. */
export class PostCard extends Component<{ Args: { post: Post } }> {
  static {
    template(
      '<article class="post-card"><h2>{{@post.title}}</h2><Tags @tags={{@post.tags}} /></article>',
      { component: this, scope: () => ({ Tags }) },
    )
  }
}

// A component that throws in its render.
class Broken extends Component {
  static {
    template('<p>{{this.value}}</p>', { component: this })
  }
  get value(): string {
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

export function createHostApp() {
  const app = Application.create({ autoboot: false, Resolver } as object) as Application
  app.register('router:main', Router)
  app.register('route:post', PostRoute)
  app.register('route:old-post', OldPostRoute)
  app.register('route:missing', MissingRoute)
  app.register('template:application', template('<main>{{outlet}}</main>'))
  app.register('template:index', template('<h1>Home</h1>'))
  app.register('template:form', template('<h1>The form</h1>'))
  app.register('template:missing', template('<h1>Not found</h1>'))
  app.register('template:broken', template('<Broken />', { scope: () => ({ Broken }) }))
  app.register(
    'template:post',
    template(
      '<article><h1>{{@model.title}}</h1><Tags @tags={{@model.tags}} /><p class="lang">{{@model.lang}}</p></article>',
      { scope: () => ({ Tags }) },
    ),
  )
  return app
}
