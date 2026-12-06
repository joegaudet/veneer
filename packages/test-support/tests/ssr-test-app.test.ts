import { describe, expect, it } from 'vitest'
import Route from '@ember/routing/route'
import Component from '@glimmer/component'
import { template } from '@ember/template-compiler/runtime'
import { getOwner } from '@ember/owner'
import { renderRequest } from '@veneer-ts/test-support'
import { ssrTestApp } from '@veneer-ts/test-support/ember'

class Byline extends Component<{ Args: { name: string } }> {
  static {
    template('<p class="byline">By {{this.loud}}</p>', { component: this })
  }
  get loud() {
    return this.args.name.toUpperCase()
  }
}

class PostRoute extends Route {
  override model(params: { id: string }) {
    const request = getOwner(this)?.lookup('veneer:request') as { props: { title?: string } }
    return { id: params.id, title: request.props.title ?? `Post ${params.id}` }
  }
}

const render = ssrTestApp({
  map() {
    this.route('post', { path: '/posts/:id' })
  },
  registry: {
    'route:post': PostRoute,
    'template:application': template('<main>{{outlet}}</main>'),
    'template:index': template('<h1>Home</h1>'),
    'template:post': template(
      '<article><h1>{{@model.title}}</h1><Byline @name="ada" /></article>',
      { scope: () => ({ Byline }) },
    ),
  },
})

describe('ssrTestApp', () => {
  it('renders a route of the app to HTML', async () => {
    const result = await render(renderRequest({ url: '/' }))
    expect(result).toMatchObject({ status: 200, body: '<main><h1>Home</h1></main>' })
  })

  it('renders a route with a dynamic segment, a model and a component', async () => {
    const result = await render(renderRequest({ url: '/posts/7' }))
    expect(result.body).toBe(
      '<main><article><h1>Post 7</h1><p class="byline">By ADA</p></article></main>',
    )
  })

  it('gives the props of the request to the app', async () => {
    const result = await render(renderRequest({ url: '/posts/7', props: { title: 'Ship it' } }))
    expect(result.body).toContain('<h1>Ship it</h1>')
  })

  it('answers 404 for a URL that no route has', async () => {
    const result = await render(renderRequest({ url: '/nope' }))
    expect(result.status).toBe(404)
  })

  it('makes an app with only the index route when there is no map', async () => {
    const empty = ssrTestApp({ registry: { 'template:index': template('<p>Only</p>') } })
    expect((await empty(renderRequest())).body).toBe('<p>Only</p>')
    expect((await empty(renderRequest({ url: '/posts/1' }))).status).toBe(404)
  })
})
