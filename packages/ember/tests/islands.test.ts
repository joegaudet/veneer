import { afterEach, describe, expect, it } from 'vitest'
import Application from '@ember/application'
import Service from '@ember/service'
import Component from '@glimmer/component'
import { on } from '@ember/modifier'
import { getOwner } from '@ember/owner'
import { renderSettled } from '@ember/renderer'
import { trackedObject } from '@ember/reactive/collections'
import { template } from '@ember/template-compiler/runtime'
import { islandMarkup } from '@veneer-ts/ssr'
import { bootIslands } from '@veneer-ts/ember'
import { openPage, type Page } from './support/dom'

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
const rootOf = (name: string) =>
  page!.document.querySelector(`[data-veneer-island="${name}"] [data-veneer-root]`)!

describe('bootIslands', () => {
  it('renders each island into its root, with the props as args', async () => {
    const post = { title: 'Hi <there>', tags: ['a', 'b'] }
    page = openPage(
      '<h1>Rails page</h1>' +
        island('PostCard', { post }, '<article><h2>server</h2></article>') +
        island('Counter', { start: 5 }),
    )
    const server = rootOf('PostCard').firstChild
    const handle = bootIslands({ islands: { PostCard, Counter } })
    expect(rootOf('PostCard').innerHTML).toBe(
      '<article><h2>Hi &lt;there&gt;</h2><b>a</b><b>b</b></article>',
    )
    // The client replaces the server HTML: no rehydration for islands.
    expect(rootOf('PostCard').firstChild).not.toBe(server)
    expect(rootOf('Counter').innerHTML).toBe('<button type="button">5</button>')
    expect(page.document.querySelector('h1')!.textContent).toBe('Rails page')
    handle.destroy()
  })

  it('makes a live component: a click updates the tracked state', async () => {
    page = openPage(island('Counter', { start: 1 }))
    const handle = bootIslands({ islands: { Counter } })
    const button = rootOf('Counter').querySelector('button')!
    button.click()
    await renderSettled()
    expect(button.textContent).toBe('2')
    handle.destroy()
  })

  it('gives the owner to the islands, so a component can use services', async () => {
    page = openPage(island('Greeting', { name: 'Ada' }))
    const app = Application.create({ autoboot: false, Resolver }) as Application
    app.register('service:greeter', Greeter)
    await app.boot()
    const owner = app.buildInstance()
    const handle = bootIslands({ islands: { Greeting }, owner })
    expect(rootOf('Greeting').innerHTML).toBe('<p>Hello, Ada</p>')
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
    expect(rootOf('Counter').innerHTML).toBe('<button type="button">1</button>')
    expect(rootOf('PostCard').innerHTML).toBe('server')
    handle.destroy()
  })

  it('refuses an island that it does not know, by name, and renders nothing', () => {
    page = openPage(island('Counter', { start: 1 }, 'server') + island('Missing', {}, 'server'))
    expect(() => bootIslands({ islands: { Counter } })).toThrow(
      'bootIslands: no island "Missing" in islands',
    )
    expect(() => bootIslands({ islands: { Counter, toString: Counter } })).toThrow(/"Missing"/)
    expect(rootOf('Counter').innerHTML).toBe('server')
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
    expect(rootOf('Counter').innerHTML).toBe('')
  })
})
