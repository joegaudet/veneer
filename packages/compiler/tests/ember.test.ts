import { describe, expect, it } from 'vitest'
import { Preprocessor } from 'content-tag'
import Application from '@ember/application'
import { concat } from '@ember/helper'
import EmberRouter from '@ember/routing/router'
import Route from '@ember/routing/route'
import { template } from '@ember/template-compiler/runtime'
import { createEmberRenderer } from '@veneer-ts/ssr/ember'
import type { RenderRequest } from '@veneer-ts/ssr'
import { rewriteLiterals, transformModule } from '../src/index'

// The rewrite must give valid Glimmer that does what the literal says. A small app renders the
// rewritten templates in Node, as packages/ssr/tests/ember.test.ts does.
class Router extends EmberRouter {
  override location = 'none'
  override rootURL = '/'
}
Router.map(function () {
  this.route('strict')
  this.route('strings')
  this.route('strict-strings')
  this.route('module')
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

// Template strings in a loose-mode template. In loose mode "concat" is a global helper.
const looseStrings = rewriteLiterals(
  [
    '<h1>{{`Hello ${@model.title}!`}}</h1>',
    '<TagList @tags={{[`${@model.tags.length} tags`, `say "hi"`, `a\\`b \\${c} d\\\\e`]}} />',
    '<p title={{`${@model.title}-${@model.tags.length}`}}>{{`line 1',
    'line 2 ${@model.tags.length}`}}</p>',
    '{{#each @model.tags as |tag|}}<i>{{`#${tag}`}}</i>{{/each}}',
    '<b>{{`${(if @model.title "named" "anonymous")}${``} ${`nested ${@model.tags.length}`}`}}</b>',
  ].join('\n'),
)

// Template strings in a strict-mode template. "concat" must be in scope: the module transform
// imports it for a .gjs or .gts module.
const strictStrings = rewriteLiterals('<p>{{`${@model.title}: ${@model.tags.length}`}}</p>')

// A .gjs module after the module transform. content-tag finds each <template> of the result, and
// the runtime template compiler of ember-source 7.4.2 compiles it in strict mode, with the names
// that the module imports and declares as the scope. In an app, babel-plugin-ember-template-
// compilation does this step. (The `eval` scope that `content-tag` writes does not work in
// Vitest: the module runner renames each import.)
const gjs = [
  '// A template-only component.',
  'const Badge = <template><b class={{`badge ${@kind}`}}>{{@label}}</b></template>;',
  'export default <template>',
  '  <Badge @kind="new" @label={{`${@count} ${`new`} items`}} />',
  '</template>;',
].join('\n')

function compileModule(): object {
  const { code } = transformModule(gjs, 'badge.gjs')
  const header = "// A template-only component.\nimport { concat } from '@ember/helper';const Badge"
  expect(code.startsWith(header)).toBe(true)
  const [badge, main] = new Preprocessor().parse(code, { filename: 'badge.gjs' })
  if (!badge || !main) throw new Error('expected two templates')
  const Badge = template(badge.contents, { scope: () => ({ concat }) })
  return template(main.contents, { scope: () => ({ concat, Badge }) })
}

function createApp() {
  const app = Application.create({ autoboot: false, Resolver } as object) as Application
  app.register('router:main', Router)
  app.register('route:index', IndexRoute)
  app.register('route:strings', IndexRoute)
  app.register('route:strict-strings', IndexRoute)
  app.register('template:application', template('<main>{{outlet}}</main>'))
  // The template() types ask for a scope. An empty scope does not change loose mode:
  // node_modules/ember-source/types/stable/@ember/template-compiler/lib/template.d.ts
  app.register('template:index', template(loose, { strictMode: false, scope: () => ({}) }))
  app.register('template:strict', template(strict))
  app.register('template:strings', template(looseStrings, { strictMode: false, scope: () => ({}) }))
  app.register('template:strict-strings', template(strictStrings, { scope: () => ({ concat }) }))
  app.register(
    'component:tag-list',
    template('<ol>{{#each @tags as |tag|}}<li>{{tag}}</li>{{/each}}</ol>'),
  )
  return app
}

const request = (url: string): RenderRequest => ({ url, headers: {}, props: {} })

describe('template strings in Ember', () => {
  it('renders template strings in a loose-mode template', async () => {
    const render = createEmberRenderer({ app: createApp })
    const result = await render(request('/strings'))
    expect(result.body).toBe(
      [
        '<main><h1>Hello Ship it!</h1>',
        '<ol><li>2 tags</li><li>say "hi"</li><li>a`b ${c} d\\e</li></ol>',
        '<p title="Ship it-2">line 1',
        'line 2 2</p>',
        '<i>#x</i><i>#y</i>',
        '<b>named nested 2</b></main>',
      ].join('\n'),
    )
  })

  it('renders template strings in a strict-mode template with concat in scope', async () => {
    const render = createEmberRenderer({ app: createApp })
    const result = await render(request('/strict-strings'))
    expect(result.body).toBe('<main><p>Ship it: 2</p></main>')
  })

  it('needs concat in scope in strict mode: ember-source 7.4.2 has no concat keyword', () => {
    expect(() => template(strictStrings)).toThrow(/concat/)
  })

  it('renders a .gjs module after the module transform', async () => {
    const Greeting = compileModule()
    const render = createEmberRenderer({
      app: () => {
        const app = createApp()
        app.register(
          'template:module',
          template('<Greeting @count={{3}} />', { scope: () => ({ Greeting }) }),
        )
        return app
      },
    })
    const result = await render(request('/module'))
    expect(result.body).toBe('<main>\n  <b class="badge new">3 new items</b>\n</main>')
  })
})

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
