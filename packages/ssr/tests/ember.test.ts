import { describe, expect, it } from 'vitest'
import Application from '@ember/application'
import EmberRouter from '@ember/routing/router'
import Route from '@ember/routing/route'
import type Transition from '@ember/routing/transition'
import Component from '@glimmer/component'
import { template } from '@ember/template-compiler/runtime'
import { getOwner } from '@ember/owner'
import { getOnerror, setOnerror } from '@ember/-internals/error-handling'
import { createEmberRenderer } from '@veneer-ts/ssr/ember'
import { renderRequest } from '@veneer-ts/test-support'

// A small app, as an app module would export it. Each test boots its own renderer.
class Router extends EmberRouter {
  override location = 'none'
  override rootURL = '/'
}
Router.map(function () {
  this.route('post', { path: '/posts/:id' })
  this.route('old-post', { path: '/p/:id' })
  this.route('broken')
  this.route('missing', { path: '/*path' })
})

interface Request {
  props: Record<string, unknown>
  status: number
  headers: Record<string, string>
}
const lookup = <T>(object: object, name: string): T =>
  (getOwner(object) as unknown as { lookup(name: string): T }).lookup(name)
const requestOf = (route: Route): Request => lookup<Request>(route, 'veneer:request')

class PostRoute extends Route {
  override model(params: { id: string }) {
    const post = requestOf(this).props['post']
    return post ?? { id: params.id, title: `Fetched ${params.id}` }
  }
}

class OldPostRoute extends Route {
  override beforeModel(transition: Transition) {
    const router = lookup<{ transitionTo(...args: unknown[]): void }>(this, 'service:router')
    router.transitionTo('post', transition.to?.params?.['id'] ?? '1')
  }
}

class MissingRoute extends Route {
  override model() {
    requestOf(this).status = 404
  }
}

class Byline extends Component<{ Args: { name: string } }> {
  static {
    template('<p class="byline">By {{this.loud}}</p>', { component: this })
  }
  get loud() {
    return this.args.name.toUpperCase()
  }
}

// A component that throws in its render: Ember throws the error in the run loop, after
// `instance.visit()` has its result.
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

function createApp() {
  const app = Application.create({ autoboot: false, Resolver } as object) as Application
  app.register('router:main', Router)
  app.register('route:post', PostRoute)
  app.register('route:old-post', OldPostRoute)
  app.register('route:missing', MissingRoute)
  app.register('template:application', template('<main>{{outlet}}</main>'))
  app.register('template:index', template('<h1>Home</h1>'))
  app.register('template:missing', template('<h1>Not found</h1>'))
  app.register('template:broken', template('<Broken />', { scope: () => ({ Broken }) }))
  app.register(
    'template:post',
    template('<article><h1>{{@model.title}}</h1><Byline @name="ada" /></article>', {
      scope: () => ({ Byline }),
    }),
  )
  return app
}

describe('createEmberRenderer', () => {
  it('renders a route of a stock Ember app to HTML', async () => {
    const render = createEmberRenderer({ app: createApp })
    const result = await render(renderRequest({ url: '/' }))
    expect(result).toEqual({
      status: 200,
      head: '',
      body: '<main><h1>Home</h1></main>',
      headers: {},
      state: { url: '/', props: {} },
    })
  })

  it('gives the props of the host to the app, so the app does not fetch', async () => {
    const render = createEmberRenderer({ app: createApp })
    const post = { id: '42', title: 'Ship the spike' }
    const result = await render(renderRequest({ url: '/posts/42', props: { post } }))
    expect(result.body).toBe(
      '<main><article><h1>Ship the spike</h1><p class="byline">By ADA</p></article></main>',
    )
    expect(result.state).toEqual({ url: '/posts/42', props: { post } })
  })

  it('renders the same route without props, as the browser app does', async () => {
    const render = createEmberRenderer({ app: createApp })
    const result = await render(renderRequest({ url: '/posts/7' }))
    expect(result.body).toContain('<h1>Fetched 7</h1>')
  })

  it('keeps the requests apart', async () => {
    const render = createEmberRenderer({ app: createApp })
    const [a, b] = await Promise.all([
      render(renderRequest({ url: '/posts/1', props: { post: { title: 'One' } } })),
      render(renderRequest({ url: '/posts/2', props: { post: { title: 'Two' } } })),
    ])
    expect(a.body).toContain('<h1>One</h1>')
    expect(b.body).toContain('<h1>Two</h1>')
  })

  it('answers a redirect of the app with 302 and the new location', async () => {
    const render = createEmberRenderer({ app: createApp })
    const result = await render(renderRequest({ url: '/p/9' }))
    expect(result.status).toBe(302)
    expect(result.headers).toEqual({ location: '/posts/9' })
    expect(result.state.url).toBe('/posts/9')
  })

  it('uses the status that a route sets', async () => {
    const render = createEmberRenderer({ app: createApp })
    const result = await render(renderRequest({ url: '/no/such/page' }))
    expect(result.status).toBe(404)
    expect(result.body).toBe('<main><h1>Not found</h1></main>')
  })

  it('serializes what the app writes into the head', async () => {
    const titled = () => {
      const app = createApp()
      app.register('template:index', template('<h1>Home</h1>'))
      app.register(
        'route:index',
        class extends Route {
          override model() {
            const document = lookup<Document>(this, 'service:-document')
            const title = document.createElement('title')
            title.appendChild(document.createTextNode('Home & more'))
            document.head.appendChild(title)
          }
        },
      )
      return app
    }
    const result = await createEmberRenderer({ app: titled })(renderRequest({ url: '/' }))
    expect(result.head).toBe('<title>Home &amp; more</title>')
  })

  it('writes the serialization markers of Glimmer with rehydrate: true', async () => {
    const render = createEmberRenderer({ app: createApp, rehydrate: true })
    const post = { id: '42', title: 'Ship the spike' }
    const result = await render(renderRequest({ url: '/posts/42', props: { post } }))
    // The first node is the marker that the rehydration builder looks for
    // (SERIALIZATION_FIRST_NODE_STRING of @glimmer/runtime).
    expect(result.body.startsWith('<!--%+b:0%-->')).toBe(true)
    expect(result.body.endsWith('<!--%-b:0%-->')).toBe(true)
    expect(result.body.replace(/<!--[^>]*-->/g, '')).toBe(
      '<main><article><h1>Ship the spike</h1><p class="byline">By ADA</p></article></main>',
    )
    expect(result.status).toBe(200)
    expect(result.state).toEqual({ url: '/posts/42', props: { post } })
  })

  it('writes no markers without rehydrate', async () => {
    const result = await createEmberRenderer({ app: createApp })(renderRequest({ url: '/' }))
    expect(result.body).not.toContain('<!--')
  })

  it('gives the CSRF field and the form state of the host to the app, through veneer:request', async () => {
    const seen: Record<string, unknown>[] = []
    const withForm = () => {
      const app = createApp()
      app.register(
        'route:index',
        class extends Route {
          override model() {
            seen.push(lookup<Record<string, unknown>>(this, 'veneer:request'))
          }
        },
      )
      return app
    }
    const csrf = { field: 'authenticity_token', token: 'k9+/Zx==' }
    const form = { name: 'create-comment', error: { kind: 'failed' as const } }
    const render = createEmberRenderer({ app: withForm })
    await render(renderRequest({ url: '/', csrf, form }))
    await render(renderRequest({ url: '/' }))
    expect(seen[0]).toMatchObject({ csrf, form })
    expect(seen[1]).not.toHaveProperty('csrf')
    expect(seen[1]).not.toHaveProperty('form')
  })

  it('boots the app one time for many requests', async () => {
    let made = 0
    const render = createEmberRenderer({
      app: () => {
        made += 1
        return createApp()
      },
    })
    await render(renderRequest({ url: '/' }))
    await render(renderRequest({ url: '/posts/1' }))
    expect(made).toBe(1)
  })

  it('rejects a request when its route template throws, and renders the next request', async () => {
    const render = createEmberRenderer({ app: createApp })
    await expect(render(renderRequest({ url: '/broken' }))).rejects.toThrow('the render failed')
    const next = await render(renderRequest({ url: '/' }))
    expect(next.body).toBe('<main><h1>Home</h1></main>')
  })

  it('gives a render error to the request that threw it, when requests run at the same time', async () => {
    const render = createEmberRenderer({ app: createApp })
    const urls = ['/', '/broken', '/posts/1', '/broken', '/']
    const results = await Promise.allSettled(urls.map(url => render(renderRequest({ url }))))
    expect(results.map(result => result.status)).toEqual([
      'fulfilled',
      'rejected',
      'fulfilled',
      'rejected',
      'fulfilled',
    ])
  })

  it('gives each other error to the onerror of the app', async () => {
    const seen: unknown[] = []
    setOnerror((error: unknown) => seen.push(error))
    try {
      const render = createEmberRenderer({ app: createApp })
      await expect(render(renderRequest({ url: '/broken' }))).rejects.toThrow('the render failed')
      expect(seen).toEqual([])
      const other = new Error('not a render error')
      getOnerror()?.(other)
      expect(seen).toEqual([other])
    } finally {
      setOnerror(undefined)
    }
  })
})
