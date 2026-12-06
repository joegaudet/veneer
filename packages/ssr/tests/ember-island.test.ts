import { describe, expect, it } from 'vitest'
import Application from '@ember/application'
import Service from '@ember/service'
import Component from '@glimmer/component'
import { template } from '@ember/template-compiler/runtime'
import { getOwner } from '@ember/owner'
import { createIslandRenderer } from '@veneer-ts/ssr/ember'
import { IslandNotFoundError, islandMarkup } from '@veneer-ts/ssr'

interface Post {
  title: string
  tags: string[]
}

class PostCard extends Component<{ Args: { post: Post } }> {
  static {
    template(
      '<article class="post-card"><h2>{{@post.title}}</h2>' +
        '<ul>{{#each @post.tags as |tag|}}<li>{{tag}}</li>{{/each}}</ul></article>',
      { component: this },
    )
  }
}

// A component that uses a service: it needs the owner of an app.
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
    const greeter = getOwner(this)!.lookup('service:greeter') as Greeter
    return greeter.greet(this.args.name)
  }
}

// Each instance records its destruction, so a test can see that the renderer cleans up.
const destroyed: string[] = []
class Tracked extends Component<{ Args: { id: string } }> {
  static {
    template('<i>{{@id}}</i>', { component: this })
  }
  override willDestroy() {
    super.willDestroy()
    destroyed.push(this.args.id)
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
  const app = Application.create({ autoboot: false, Resolver }) as Application
  app.register('service:greeter', Greeter)
  return app
}

const settle = () => new Promise(done => setTimeout(done, 0))

describe('createIslandRenderer', () => {
  it('renders a component with the props as args, in the markup of the contract', async () => {
    const renderIsland = createIslandRenderer({ islands: { PostCard } })
    const props = { post: { title: 'Islands & more', tags: ['ember', 'rails'] } }
    const result = await renderIsland({ name: 'PostCard', props, headers: {} })
    expect(result).toEqual({
      status: 200,
      html: islandMarkup({
        name: 'PostCard',
        props,
        body:
          '<article class="post-card"><h2>Islands &amp; more</h2>' +
          '<ul><li>ember</li><li>rails</li></ul></article>',
      }),
    })
  })

  it('throws IslandNotFoundError for a name that it does not have', async () => {
    const renderIsland = createIslandRenderer({ islands: { PostCard } })
    for (const name of ['Nope', 'constructor', 'toString', '__proto__']) {
      const result = renderIsland({ name, props: {}, headers: {} })
      await expect(result).rejects.toThrow(IslandNotFoundError)
      await expect(renderIsland({ name, props: {}, headers: {} })).rejects.toThrow(
        `no island ${name}`,
      )
    }
  })

  it('refuses an island name that the markup cannot carry', () => {
    expect(() => createIslandRenderer({ islands: { 'bad name': PostCard } })).toThrow(
      /island name "bad name" must match/,
    )
  })

  it('gives each island the owner of an app, so it can use services', async () => {
    let made = 0
    const renderIsland = createIslandRenderer({
      islands: { Greeting },
      app: () => {
        made += 1
        return createApp()
      },
    })
    const a = await renderIsland({ name: 'Greeting', props: { name: 'Ada' }, headers: {} })
    const b = await renderIsland({ name: 'Greeting', props: { name: 'Bo' }, headers: {} })
    expect(a.html).toContain('<div data-veneer-root><p>Hello, Ada</p></div>')
    expect(b.html).toContain('<div data-veneer-root><p>Hello, Bo</p></div>')
    expect(made).toBe(1)
  })

  it('keeps the requests apart and destroys what it renders', async () => {
    for (const app of [undefined, createApp]) {
      destroyed.length = 0
      const renderIsland = createIslandRenderer(
        app ? { islands: { Tracked }, app } : { islands: { Tracked } },
      )
      const [a, b] = await Promise.all([
        renderIsland({ name: 'Tracked', props: { id: 'a' }, headers: {} }),
        renderIsland({ name: 'Tracked', props: { id: 'b' }, headers: {} }),
      ])
      expect(a.html).toContain('<i>a</i>')
      expect(b.html).toContain('<i>b</i>')
      await settle()
      expect(destroyed.sort()).toEqual(['a', 'b'])
    }
  })

  it('leaves no global Element behind in Node', async () => {
    const renderIsland = createIslandRenderer({ islands: { PostCard } })
    await renderIsland({ name: 'PostCard', props: { post: { title: 'x', tags: [] } }, headers: {} })
    expect('Element' in globalThis).toBe(false)
  })
})
