import { describe, expect, it } from 'vitest'
import Application from '@ember/application'
import type ApplicationInstance from '@ember/application/instance'
import Service from '@ember/service'
import { getOwner } from '@ember/owner'
import { on } from '@ember/modifier'
import { renderSettled } from '@ember/renderer'
import { trackedObject } from '@ember/reactive/collections'
import Component from '@glimmer/component'
import { template } from '@ember/template-compiler/runtime'
import { renderToString } from '@veneer-ts/test-support/ember'

class Byline extends Component<{ Args: { name: string } }> {
  static {
    template('<p class="byline">By {{this.loud}}</p>', { component: this })
  }
  /** A getter that reads the args. The args are tracked. */
  get loud() {
    return this.args.name.toUpperCase()
  }
}

const Card = template(
  '<section><h2>{{@title}}</h2>{{yield @title.length}}<footer>{{yield to="footer"}}</footer></section>',
)

describe('renderToString', () => {
  it('renders a template-only component with its args', () => {
    const Greeting = template('<p>Hello, {{@name}}!</p>')
    expect(renderToString(Greeting, { args: { name: 'Ada' } })).toBe('<p>Hello, Ada!</p>')
  })

  it('escapes the text and the attributes', () => {
    const Link = template('<a title={{@title}}>{{@text}}</a>')
    const html = renderToString(Link, { args: { title: 'a "b" & c', text: '<b>bold</b> & co' } })
    expect(html).toBe('<a title="a &quot;b&quot; &amp; c">&lt;b&gt;bold&lt;/b&gt; &amp; co</a>')
  })

  it('renders a class component with a getter that reads the args', () => {
    expect(renderToString(Byline, { args: { name: 'ada' } })).toBe('<p class="byline">By ADA</p>')
  })

  it('renders a block and its block params, and a named block', () => {
    const Page = template(
      '<Card @title={{@title}}><:default as |length|>{{@body}} ({{length}})</:default><:footer>The end</:footer></Card>',
      { scope: () => ({ Card }) },
    )
    expect(renderToString(Page, { args: { title: 'Ship it', body: 'Body text' } })).toBe(
      '<section><h2>Ship it</h2>Body text (7)<footer>The end</footer></section>',
    )
  })

  it('renders without args, and an empty block as the comment of Glimmer', () => {
    expect(renderToString(template('<hr>'))).toBe('<hr>')
    // Glimmer keeps a place for the block with an empty comment, as the server render does.
    expect(renderToString(template('{{#if @show}}x{{/if}}'))).toBe('<!---->')
  })

  it('does not run modifiers: they need a browser', () => {
    const Button = template('<button type="button" {{on "click" @go}}>Go</button>', {
      scope: () => ({ on }),
    })
    expect(renderToString(Button, { args: { go: () => {} } })).toBe(
      '<button type="button">Go</button>',
    )
  })

  it('gives the services of the owner to the component', async () => {
    class GreetingService extends Service {
      greet(name: string) {
        return `Hi, ${name}`
      }
    }
    class Greeting extends Component<{ Args: { name: string } }> {
      static {
        template('<p>{{this.text}}</p>', { component: this })
      }
      get text() {
        const greeting = getOwner(this)?.lookup('service:greeting') as GreetingService
        return greeting.greet(this.args.name)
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
    const app = Application.create({ autoboot: false, Resolver } as object) as Application
    app.register('service:greeting', GreetingService)
    await app.boot()
    const owner: ApplicationInstance = app.buildInstance()
    await owner.boot({ isBrowser: false, shouldRender: false })
    try {
      expect(renderToString(Greeting, { args: { name: 'Ada' }, owner })).toBe('<p>Hi, Ada</p>')
      expect(renderToString(Greeting, { args: { name: 'Bo' }, owner })).toBe('<p>Hi, Bo</p>')
    } finally {
      owner.destroy()
      app.destroy()
    }
  })

  it('throws the error of the component', () => {
    class Broken extends Component {
      static {
        template('<p>{{this.value}}</p>', { component: this })
      }
      get value(): string {
        throw new Error('no value')
      }
    }
    expect(() => renderToString(Broken)).toThrow('no value')
  })

  for (const [label, owner] of [
    ['a new owner', undefined],
    ['your owner', {}],
  ] as const) {
    it(`destroys the render with ${label}: a change of tracked state does not render it again`, async () => {
      const state = trackedObject({ value: 'one' })
      let renders = 0
      const read = () => {
        renders += 1
        return state.value
      }
      const Reader = template('<p>{{read}}</p>', { scope: () => ({ read }) })
      expect(renderToString(Reader, owner ? { owner } : {})).toBe('<p>one</p>')
      state.value = 'two'
      await renderSettled()
      await new Promise(resolve => setTimeout(resolve, 10))
      expect(renders).toBe(1)
    })
  }
})

// ember-source 7.4.2 reads the global `Element` in renderComponent (shared-chunks, line 1590:
// `into instanceof Element`). Node has no `Element`, so renderToString defines one for the length
// of the call.
describe('renderToString and the global Element', () => {
  it('removes the Element that it defines, after the call', () => {
    expect('Element' in globalThis).toBe(false)
    renderToString(template('<p>x</p>'))
    expect('Element' in globalThis).toBe(false)
  })

  it('removes it after an error too', () => {
    const boom = () => {
      throw new Error('boom')
    }
    const Broken = template('<p>{{boom}}</p>', { scope: () => ({ boom }) })
    expect(() => renderToString(Broken)).toThrow('boom')
    expect('Element' in globalThis).toBe(false)
  })

  it('keeps an Element that is there before the call', () => {
    class Element {}
    Object.defineProperty(globalThis, 'Element', { value: Element, configurable: true })
    try {
      expect(renderToString(template('<p>x</p>'))).toBe('<p>x</p>')
      expect(Reflect.get(globalThis, 'Element')).toBe(Element)
    } finally {
      Reflect.deleteProperty(globalThis, 'Element')
    }
  })
})
