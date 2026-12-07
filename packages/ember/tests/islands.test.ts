import { afterEach, describe, expect, it } from 'vitest'
import Application from '@ember/application'
import type ApplicationInstance from '@ember/application/instance'
import Service from '@ember/service'
import Component from '@glimmer/component'
import { on } from '@ember/modifier'
import { getOwner, type default as Owner } from '@ember/owner'
import { renderSettled } from '@ember/renderer'
import { trackedObject } from '@ember/reactive/collections'
import { template } from '@ember/template-compiler/runtime'
import { islandMarkup } from '@veneer-ts/ssr'
import { bootIslands } from '@veneer-ts/ember'
import { ConstantsImpl } from '@glimmer/program'
import { openPage, type Page } from './support/dom'
import { harnessEnv } from './support/harness-env'
import { IslandHarness, MainHarness } from './support/harnesses'
import { componentTree, node } from './support/render-tree'

interface Post {
  title: string
  tags: string[]
}

class PostCard extends Component<{ Args: { post: Post } }> {
  static {
    template(
      '<article><h2>{{@post.title}}</h2>{{#each @post.tags as |tag|}}<b>{{tag}}</b>{{/each}}</article>',
      { component: this },
    )
  }
}

const destroyed: string[] = []
class Counter extends Component<{ Args: { start: number } }> {
  static {
    template('<button type="button" {{on "click" this.add}}>{{this.state.count}}</button>', {
      component: this,
      scope: () => ({ on }),
    })
  }
  state = trackedObject({ count: this.args.start })
  add = () => {
    this.state.count += 1
  }
  override willDestroy() {
    super.willDestroy()
    destroyed.push('Counter')
  }
}

class Greeter extends Service {
  greet(name: string) {
    return `Hello, ${name}`
  }
}
class Greeting extends Component<{ Args: { name: string } }> {
  static {
    template('<p>{{this.text}}</p>', { component: this })
  }
  get text() {
    return (getOwner(this)!.lookup('service:greeter') as Greeter).greet(this.args.name)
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

let page: Page | undefined
afterEach(async () => {
  await page?.close()
  page = undefined
})

const island = (name: string, props: Record<string, unknown>, body = '') =>
  islandMarkup({ name, props, body })
const islandNamed = (name: string) => new IslandHarness(harnessEnv(page!)).named(name)
// The root element itself, for the checks of node identity and of the HTML that Ember writes.
const rootOf = (name: string) =>
  page!.document.querySelector(`[data-veneer-island="${name}"] [data-veneer-root]`)!

describe('bootIslands', () => {
  it('renders each island into its root, with the props as args', async () => {
    const post = { title: 'Hi <there>', tags: ['a', 'b'] }
    page = openPage(
      '<main><h1>Rails page</h1></main>' +
        island('PostCard', { post }, '<article><h2>server</h2></article>') +
        island('Counter', { start: 5 }),
    )
    const server = rootOf('PostCard').firstChild
    const handle = bootIslands({ islands: { PostCard, Counter } })
    const postCard = await islandNamed('PostCard')
    await postCard.heading.should.equal('Hi <there>')
    await postCard.content.should.equal('Hi <there>ab')
    // The escaped HTML that Ember writes, as the browser parses it.
    expect(rootOf('PostCard').innerHTML).toBe(
      '<article><h2>Hi &lt;there&gt;</h2><b>a</b><b>b</b></article>',
    )
    // The client replaces the server HTML: no rehydration for islands.
    expect(rootOf('PostCard').firstChild).not.toBe(server)
    await (await islandNamed('Counter')).label.should.equal('5')
    await new MainHarness(harnessEnv(page)).heading.should.equal('Rails page')
    handle.destroy()
  })

  it('makes a live component: a click updates the tracked state', async () => {
    page = openPage(island('Counter', { start: 1 }))
    const handle = bootIslands({ islands: { Counter } })
    const counter = await islandNamed('Counter')
    await counter.press()
    await counter.label.should.equal('2')
    handle.destroy()
  })

  it('gives the owner to the islands, so a component can use services', async () => {
    page = openPage(island('Greeting', { name: 'Ada' }))
    const app = Application.create({ autoboot: false, Resolver }) as Application
    app.register('service:greeter', Greeter)
    await app.boot()
    const owner = app.buildInstance()
    const handle = bootIslands({ islands: { Greeting }, owner })
    await (await islandNamed('Greeting')).content.should.equal('Hello, Ada')
    handle.destroy()
    owner.destroy()
  })

  it('boots only the islands under root', async () => {
    page = openPage(
      `<section id="a">${island('Counter', { start: 1 })}</section>` +
        `<section id="b">${island('PostCard', { post: { title: 'x', tags: [] } }, 'server')}</section>`,
    )
    const root = page.document.getElementById('a')!
    const handle = bootIslands({ islands: { Counter }, root })
    await (await islandNamed('Counter')).label.should.equal('1')
    await (await islandNamed('PostCard')).content.should.equal('server')
    handle.destroy()
  })

  it('refuses an island that it does not know, by name, and renders nothing', async () => {
    page = openPage(island('Counter', { start: 1 }, 'server') + island('Missing', {}, 'server'))
    expect(() => bootIslands({ islands: { Counter } })).toThrow(
      'bootIslands: no island "Missing" in islands',
    )
    expect(() => bootIslands({ islands: { Counter, toString: Counter } })).toThrow(/"Missing"/)
    await (await islandNamed('Counter')).content.should.equal('server')
  })

  it('refuses an island with bad props, by name', () => {
    page = openPage(
      '<div data-veneer-island="Counter"><script type="application/json" data-veneer-props>' +
        '[1]</script><div data-veneer-root></div></div>',
    )
    expect(() => bootIslands({ islands: { Counter } })).toThrow(
      'bootIslands: the props of the island "Counter" are not a JSON object',
    )
    page.document.querySelector('script')!.textContent = '{nope'
    expect(() => bootIslands({ islands: { Counter } })).toThrow(
      'bootIslands: the props of the island "Counter" are not a JSON object',
    )
    page.document.querySelector('script')!.remove()
    expect(() => bootIslands({ islands: { Counter } })).toThrow(
      'bootIslands: the island "Counter" has no props script or no root',
    )
  })

  it('destroys the components and empties the roots on destroy()', async () => {
    destroyed.length = 0
    page = openPage(island('Counter', { start: 1 }))
    const handle = bootIslands({ islands: { Counter } })
    handle.destroy()
    await renderSettled()
    await new Promise(done => setTimeout(done, 0))
    expect(destroyed).toEqual(['Counter'])
    await (await islandNamed('Counter')).content.should.equal('')
  })
})

// The components of the tests of the debug render tree. `Card` is a class component with a
// child, `Note` is template-only, and `Shelf` renders `Card`.
const Tag = template('<b>{{@label}}</b>')
class Card extends Component<{ Args: { title: string } }> {
  static {
    template('<article>{{@title}} <Tag @label="new" /></article>', {
      component: this,
      scope: () => ({ Tag }),
    })
  }
}
const Note = template('<p>{{@text}}</p>')
const Shelf = template('<section><Card @title="inner" /></section>', { scope: () => ({ Card }) })
class Broken extends Component {
  static {
    template('<p>never</p>', { component: this })
  }
  constructor(owner: Owner, args: object) {
    super(owner, args)
    throw new Error('Broken cannot render')
  }
}

// An app instance as the owner of the islands. `componentTree` gives it to `captureRenderTree`,
// as Ember Inspector does.
async function appOwner(): Promise<ApplicationInstance> {
  const app = Application.create({ autoboot: false, Resolver }) as Application
  await app.boot()
  return app.buildInstance()
}

describe('bootIslands in the debug render tree (Ember Inspector)', () => {
  let owner: ApplicationInstance | undefined
  afterEach(() => {
    owner?.destroy()
    owner = undefined
  })

  it('names each island root by its island name, and keeps the names of its children', async () => {
    page = openPage(island('Card', { title: 'a' }) + island('Note', { text: 'b' }))
    owner = await appOwner()
    const handle = bootIslands({ islands: { Card, Note }, owner })
    expect(componentTree(owner)).toEqual([node('Card', node('Tag')), node('Note')])
    handle.destroy()
  })

  it('keeps the name of an island component that a different island renders', async () => {
    page = openPage(island('Card', { title: 'a' }) + island('Shelf', {}))
    owner = await appOwner()
    const handle = bootIslands({ islands: { Card, Shelf }, owner })
    expect(componentTree(owner)).toEqual([
      node('Card', node('Tag')),
      node('Shelf', node('Card', node('Tag'))),
    ])
    handle.destroy()
  })

  it('uses the island name of the page, not the name of the class', async () => {
    page = openPage(island('Featured', { title: 'a' }))
    owner = await appOwner()
    const handle = bootIslands({ islands: { Featured: Card }, owner })
    expect(componentTree(owner)).toEqual([node('Featured', node('Tag'))])
    handle.destroy()
  })

  it('puts back the Glimmer method after the render, also after an error', async () => {
    const component = ConstantsImpl.prototype.component
    page = openPage(island('Note', { text: 'a' }))
    owner = await appOwner()
    bootIslands({ islands: { Note }, owner }).destroy()
    expect(ConstantsImpl.prototype.component).toBe(component)
    page.document.body.innerHTML = island('Broken', {})
    expect(() => bootIslands({ islands: { Broken }, owner })).toThrow('Broken cannot render')
    expect(ConstantsImpl.prototype.component).toBe(component)
  })
})
