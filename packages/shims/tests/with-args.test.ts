import { afterEach, describe, expect, it } from 'vitest'
import Application from '@ember/application'
import type ApplicationInstance from '@ember/application/instance'
import EmberRouter from '@ember/routing/router'
import Route from '@ember/routing/route'
import { invokeHelper } from '@ember/helper'
import { setOwner, type default as Owner } from '@ember/owner'
import { renderSettled } from '@ember/renderer'
import { trackedObject } from '@ember/reactive/collections'
import { template } from '@ember/template-compiler/runtime'
import Component from '@glimmer/component'
import { getValue } from '@glimmer/tracking/primitives/cache'
import { createDocument } from 'simple-dom'
import { createEmberRenderer } from '@veneer-ts/ssr/ember'
import { withArgs } from '@veneer-ts/shims'

// The tests render a small app in Node, as packages/ssr/tests/ember.test.ts does. The templates
// are strict mode: `template()` of '@ember/template-compiler/runtime' with an explicit scope.
class Router extends EmberRouter {
  override location = 'none'
  override rootURL = '/'
}

class Resolver {
  static create() {
    return new this()
  }
  resolve() {
    return undefined
  }
}

interface GreetingSignature {
  Args: { name: string; greeting: string; punctuation?: string }
}

// A class component. `created` counts its instances, so a test can see if Glimmer makes a new
// instance or keeps the instance.
let created = 0
class Greeting extends Component<GreetingSignature> {
  static {
    template('<p>{{@greeting}}, {{this.loud}}{{@punctuation}}</p>', { component: this })
  }
  constructor(owner: Owner, args: GreetingSignature['Args']) {
    super(owner, args)
    created += 1
  }
  get loud() {
    return this.args.name.toUpperCase()
  }
}

// A template-only component.
const Badge = template('<b>{{@label}} ({{@count}})</b>')

// A component that gives all of its own args to Greeting.
class Forward extends Component<GreetingSignature> {
  static {
    template('<section>{{#let (withArgs Greeting this.args) as |G|}}<G />{{/let}}</section>', {
      component: this,
      scope: () => ({ withArgs, Greeting }),
    })
  }
}

// A component that renders the component that it gets as an arg.
const Slot = template('<div><@body /></div>')

const scope = { withArgs, Greeting, Badge, Forward, Slot }

function createApp(source: string, model: () => object) {
  const app = Application.create({ autoboot: false, Resolver } as object) as Application
  app.register('router:main', Router)
  app.register(
    'route:index',
    class extends Route {
      override model() {
        return model()
      }
    },
  )
  app.register('template:application', template('<main>{{outlet}}</main>'))
  app.register('template:index', template(source, { scope: () => scope }))
  return app
}

async function render(source: string, model: object = {}): Promise<string> {
  const result = await createEmberRenderer({ app: () => createApp(source, () => model) })({
    url: '/',
    headers: {},
    props: {},
  })
  return result.body
}

interface TextNode {
  nodeType: number
  nodeValue: string | null
  firstChild: TextNode | null
  nextSibling: TextNode | null
}
const textOf = (node: TextNode): string => {
  if (node.nodeType === 3) return node.nodeValue ?? ''
  let text = ''
  for (let child = node.firstChild; child; child = child.nextSibling) text += textOf(child)
  return text
}

// A booted app instance that stays, so a test can change tracked state and render again.
let instances: ApplicationInstance[] = []
afterEach(() => {
  for (const instance of instances) instance.destroy()
  instances = []
  created = 0
})

async function boot(source: string, model: object): Promise<() => string> {
  const app = createApp(source, () => model)
  await app.boot()
  const instance = app.buildInstance()
  instances.push(instance)
  const document = createDocument()
  await instance.boot({
    isBrowser: false,
    // Ember types the option as a DOM Document. In Node it is a SimpleDOM document.
    document: document as unknown as Document,
    rootElement: document.body,
    shouldRender: true,
  })
  await instance.visit('/')
  return () => textOf(document.body as unknown as TextNode)
}

describe('withArgs', () => {
  it('gives the keys of an object to a class component as named args', async () => {
    const body = await render('{{#let (withArgs Greeting @model) as |G|}}<G />{{/let}}', {
      name: 'ada',
      greeting: 'Hello',
    })
    expect(body).toBe('<main><p>Hello, ADA</p></main>')
  })

  it('gives the keys of an object to a template-only component', async () => {
    const body = await render('{{#let (withArgs Badge @model) as |B|}}<B />{{/let}}', {
      label: 'New',
      count: 3,
    })
    expect(body).toBe('<main><b>New (3)</b></main>')
  })

  it('lets an arg of the invocation win over a key of the object', async () => {
    const body = await render(
      '{{#let (withArgs Greeting @model) as |G|}}<G @greeting="Bonjour" />{{/let}}',
      { name: 'ada', greeting: 'Hello' },
    )
    expect(body).toBe('<main><p>Bonjour, ADA</p></main>')
  })

  it('gives all the args of a component to a different component', async () => {
    const body = await render('<Forward @name="ada" @greeting="Hi" @punctuation="!" />')
    expect(body).toBe('<main><section><p>Hi, ADA!</p></section></main>')
  })

  it('gives a component that a different component can invoke', async () => {
    const body = await render('<Slot @body={{withArgs Badge @model}} />', { label: 'x', count: 1 })
    expect(body).toBe('<main><div><b>x (1)</b></div></main>')
  })

  it('works with the component keyword, and the last curry wins', async () => {
    const options = { name: 'ada', greeting: 'Hello' }
    const inner = await render(
      '{{#let (withArgs (component Greeting greeting="Hey") @model) as |G|}}<G />{{/let}}',
      options,
    )
    expect(inner).toBe('<main><p>Hello, ADA</p></main>')
    const outer = await render(
      '{{#let (component (withArgs Greeting @model) greeting="Hey") as |G|}}<G />{{/let}}',
      options,
    )
    expect(outer).toBe('<main><p>Hey, ADA</p></main>')
  })

  it('gives no args for a null object', async () => {
    const body = await render('{{#let (withArgs Badge null) as |B|}}<B />{{/let}}')
    expect(body).toBe('<main><b> ()</b></main>')
  })

  it('gives null for a null component, as the component keyword does', async () => {
    const body = await render(
      '{{#let (withArgs null @model) as |G|}}{{#if G}}<G />{{else}}none{{/if}}{{/let}}',
      { name: 'ada' },
    )
    expect(body).toBe('<main>none</main>')
  })
})

// An error in a template render does not reject `visit()` in ember-source 7.4.2: it is an
// unhandled rejection. So these tests call the helper with `invokeHelper`, public API:
// https://api.emberjs.com/ember/release/functions/@ember%2Fhelper/invokeHelper
describe('withArgs with invokeHelper', () => {
  async function context(): Promise<object> {
    const app = Application.create({ autoboot: false, Resolver } as object) as Application
    app.register('router:main', Router)
    await app.boot()
    const instance = app.buildInstance()
    instances.push(instance)
    const object = {}
    setOwner(object, instance)
    return object
  }

  it.each([
    ['a string as the component', ['greeting', {}], {}, 'not a string'],
    ['a number as the component', [5, {}], {}, 'not number'],
    ['a number as the object', [Greeting, 5], {}, 'must be an object'],
    ['one argument', [Greeting], {}, 'two positional arguments'],
    ['a named argument', [Greeting, {}], { name: 'x' }, 'no named arguments'],
  ])('stops for %s', async (_name, positional, named, message) => {
    const cache = invokeHelper(await context(), withArgs, () => ({ positional, named }))
    expect(() => getValue(cache)).toThrow(message)
  })

  it('keeps the curried component while the component and the keys stay the same', async () => {
    const state = trackedObject<{ args: object }>({ args: { label: 'a' } })
    const cache = invokeHelper(await context(), withArgs, () => ({
      positional: [Badge, state.args],
    }))
    const first = getValue(cache)
    expect(first).toBeTypeOf('object')
    state.args = { label: 'b' }
    expect(getValue(cache)).toBe(first)
    state.args = { label: 'b', count: 2 }
    expect(getValue(cache)).not.toBe(first)
  })
})

describe('withArgs and tracked state', () => {
  it('renders the child again when a value in the object changes, with the same instance', async () => {
    const state = trackedObject({ name: 'ada', greeting: 'Hello' })
    const text = await boot('{{#let (withArgs Greeting @model) as |G|}}<G />{{/let}}', state)
    expect(text()).toBe('Hello, ADA')
    state.name = 'grace'
    await renderSettled()
    expect(text()).toBe('Hello, GRACE')
    expect(created).toBe(1)
  })

  it('gives a new key to the child', async () => {
    const state = trackedObject<Record<string, string>>({ name: 'ada', greeting: 'Hello' })
    const text = await boot('{{#let (withArgs Greeting @model) as |G|}}<G />{{/let}}', state)
    expect(text()).toBe('Hello, ADA')
    state['punctuation'] = '!'
    await renderSettled()
    expect(text()).toBe('Hello, ADA!')
  })

  it('keeps the instance when the object is new but has the same keys', async () => {
    const state = trackedObject({ name: 'ada' })
    const text = await boot(
      '{{#let (withArgs Greeting (hash name=@model.name greeting="Hi")) as |G|}}<G />{{/let}}',
      state,
    )
    expect(text()).toBe('Hi, ADA')
    state.name = 'grace'
    await renderSettled()
    expect(text()).toBe('Hi, GRACE')
    expect(created).toBe(1)
  })

  it('renders a template-only child again', async () => {
    const state = trackedObject({ label: 'New', count: 1 })
    const text = await boot('{{#let (withArgs Badge @model) as |B|}}<B />{{/let}}', state)
    state.count = 2
    await renderSettled()
    expect(text()).toBe('New (2)')
  })

  it('renders the child again when an arg of the parent changes', async () => {
    const state = trackedObject({ name: 'ada' })
    const text = await boot('<Forward @name={{@model.name}} @greeting="Hi" />', state)
    expect(text()).toBe('Hi, ADA')
    state.name = 'grace'
    await renderSettled()
    expect(text()).toBe('Hi, GRACE')
    expect(created).toBe(1)
  })

  it('keeps the arg of the invocation when the object changes', async () => {
    const state = trackedObject({ name: 'ada', greeting: 'Hello' })
    const text = await boot(
      '{{#let (withArgs Greeting @model) as |G|}}<G @greeting="Bonjour" />{{/let}}',
      state,
    )
    state.greeting = 'Hola'
    state.name = 'grace'
    await renderSettled()
    expect(text()).toBe('Bonjour, GRACE')
  })

  it('renders a different component when the component changes', async () => {
    const state = trackedObject<{ component: object; args: object }>({
      component: Badge,
      args: { label: 'x', count: 1 },
    })
    const text = await boot(
      '{{#let (withArgs @model.component @model.args) as |C|}}<C />{{/let}}',
      state,
    )
    expect(text()).toBe('x (1)')
    state.component = Greeting
    state.args = { name: 'ada', greeting: 'Hello' }
    await renderSettled()
    expect(text()).toBe('Hello, ADA')
  })
})
