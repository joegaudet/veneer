import { describe, expect, it } from 'vitest'
import Application from '@ember/application'
import EmberRouter from '@ember/routing/router'
import Route from '@ember/routing/route'
import { template } from '@ember/template-compiler/runtime'
import { createEmberRenderer } from '@veneer-ts/ssr/ember'
import type { RenderRequest } from '@veneer-ts/ssr'
import { rewriteLiterals } from '../src/index'

// The rewrite must give valid Glimmer that does what the literal says. A small app renders the
// rewritten templates in Node, as packages/ssr/tests/ember.test.ts does.
class Router extends EmberRouter {
  override location = 'none'
  override rootURL = '/'
}
Router.map(function () {
  this.route('strict')
})

class IndexRoute extends Route {
  override model() {
    return { title: 'Ship it', tags: ['x', 'y'] }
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

// A loose-mode (.hbs) template. In loose mode "array" and "hash" are global helpers.
const loose = rewriteLiterals(
  [
    '<ul>{{#each [1, 2, "c"] as |n|}}<li>{{n}}</li>{{/each}}</ul>',
    '{{#let { title: @model.title, count: 2 } as |post|}}',
    '  <h1>{{post.title}} ({{post.count}})</h1>',
    '{{/let}}',
    '<TagList @tags={{["a", "b"]}} />',
    '{{#each [{ name: "n1", tags: ["t1"] }, { name: "n2", tags: [] }] as |item|}}',
    '  <p>{{item.name}}: {{item.tags.length}}</p>',
    '{{/each}}',
    '{{#each [@model.tags, [3]] as |list|}}<i>{{list.length}}</i>{{/each}}',
  ].join('\n'),
)

// A strict-mode (.gjs) template, compiled with no import: ember-source 7.4.2 has "array" and
// "hash" as keywords in strict mode.
const strict = rewriteLiterals(
  '{{#let { a: [1, 2], b: { c: "deep" } } as |o|}}<b>{{o.a.length}} {{o.b.c}}</b>{{/let}}',
)

function createApp() {
  const app = Application.create({ autoboot: false, Resolver } as object) as Application
  app.register('router:main', Router)
  app.register('route:index', IndexRoute)
  app.register('template:application', template('<main>{{outlet}}</main>'))
  // The template() types ask for a scope. An empty scope does not change loose mode:
  // node_modules/ember-source/types/stable/@ember/template-compiler/lib/template.d.ts
  app.register('template:index', template(loose, { strictMode: false, scope: () => ({}) }))
  app.register('template:strict', template(strict))
  app.register(
    'component:tag-list',
    template('<ol>{{#each @tags as |tag|}}<li>{{tag}}</li>{{/each}}</ol>'),
  )
  return app
}

const request = (url: string): RenderRequest => ({ url, headers: {}, props: {} })

describe('the rewritten templates in Ember', () => {
  it('gives the rewrite as stock Glimmer', () => {
    expect(loose).toContain('{{#each (array 1 2 "c") as |n|}}')
    expect(loose).toContain('{{#let (hash title=@model.title count=2) as |post|}}')
    expect(loose).toContain('<TagList @tags={{array "a" "b"}} />')
    expect(strict).toBe(
      '{{#let (hash a=(array 1 2) b=(hash c="deep")) as |o|}}<b>{{o.a.length}} {{o.b.c}}</b>{{/let}}',
    )
  })

  it('renders arrays and objects in a loose-mode template', async () => {
    const render = createEmberRenderer({ app: createApp })
    const result = await render(request('/'))
    expect(result.status).toBe(200)
    expect(result.body).toBe(
      [
        '<main><ul><li>1</li><li>2</li><li>c</li></ul>',
        '  <h1>Ship it (2)</h1>',
        '<ol><li>a</li><li>b</li></ol>',
        '  <p>n1: 1</p>',
        '  <p>n2: 0</p>',
        '<i>2</i><i>1</i></main>',
      ].join('\n'),
    )
  })

  it('renders nested literals in a strict-mode template with no import', async () => {
    const render = createEmberRenderer({ app: createApp })
    const result = await render(request('/strict'))
    expect(result.body).toBe('<main><b>2 deep</b></main>')
  })
})
