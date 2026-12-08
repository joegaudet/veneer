import { afterEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import Application from '@ember/application'
import EmberRouter from '@ember/routing/router'
import Component from '@glimmer/component'
import { on } from '@ember/modifier'
import { trackedObject } from '@ember/reactive/collections'
import { template } from '@ember/template-compiler/runtime'
import { VERSION } from '@ember/version'
import { SERIALIZATION_FIRST_NODE_STRING } from '@glimmer/runtime'
import { createEmberRenderer } from '@veneer-ts/ssr/ember'
import { renderRequest } from '@veneer-ts/test-support'
import {
  canRehydrate,
  Head,
  REHYDRATION_EMBER_VERSIONS,
  SERIALIZATION_FIRST_NODE,
  visitWithRehydration,
} from '@veneer-ts/ember'
import { openPage, type Page } from './support/dom'
import { harnessEnv } from './support/harness-env'
import { MainHarness } from './support/harnesses'

class Router extends EmberRouter {
  override location = 'none'
  override rootURL = '/'
}
Router.map(function () {})

class Counter extends Component {
  static {
    template('<button type="button" {{on "click" this.add}}>Count {{this.state.count}}</button>', {
      component: this,
      scope: () => ({ on }),
    })
  }
  state = trackedObject({ count: 0 })
  add = () => {
    this.state.count += 1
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

// The same app on the server and in the browser, as one app module gives both.
function createApp() {
  const app = Application.create({ autoboot: false, Resolver }) as Application
  app.register('router:main', Router)
  app.register('template:application', template('<main>{{outlet}}</main>'))
  app.register(
    'template:index',
    template('<Head @title="Home" /><h1>Home</h1><p>Hello {{if true "there"}}</p><Counter />', {
      scope: () => ({ Counter, Head }),
    }),
  )
  return app
}

async function serverRender() {
  const result = await createEmberRenderer({ app: createApp, rehydrate: true })(
    renderRequest({ url: '/' }),
  )
  return result
}

let page: Page | undefined
afterEach(async () => {
  await page?.close()
  page = undefined
})

describe('the pin of the rehydration shim', () => {
  it('is ember-source 7.4.x: test the shim again before a change of the version', () => {
    const require = createRequire(import.meta.url)
    const { version } = JSON.parse(
      readFileSync(require.resolve('ember-source/package.json'), 'utf8'),
    ) as { version: string }
    expect(REHYDRATION_EMBER_VERSIONS.test(version)).toBe(true)
    expect(REHYDRATION_EMBER_VERSIONS.test(VERSION)).toBe(true)
  })

  it('looks for the same first node as the rehydration builder of Glimmer', () => {
    expect(SERIALIZATION_FIRST_NODE).toBe(SERIALIZATION_FIRST_NODE_STRING)
  })
})

describe('canRehydrate', () => {
  it('is true for a server render with markers, on a version that the shim supports', async () => {
    page = openPage((await serverRender()).body)
    expect(canRehydrate(page.document.body, '7.4.2')).toBe(true)
    expect(canRehydrate(page.document.body, '7.4.10')).toBe(true)
    expect(canRehydrate(page.document.body, '7.5.0')).toBe(false)
    expect(canRehydrate(page.document.body, '6.8.0')).toBe(false)
  })

  it('is false for a page with no markers', () => {
    page = openPage('<main><h1>Home</h1></main>')
    expect(canRehydrate(page.document.body, '7.4.2')).toBe(false)
  })
})

describe('visitWithRehydration', () => {
  // Ember reads `hasDOM` when its modules load, before the test opens the page. In a browser,
  // the defaults are `isBrowser: true` and `isInteractive: true`.
  const browser = { isBrowser: true, isInteractive: true, location: 'none' }

  it('keeps the server DOM, and the app is live', async () => {
    const { body, head } = await serverRender()
    page = openPage(
      `\n    ${body}\n    <script type="application/json" id="veneer-state">{}</script>`,
    )
    page.document.head.innerHTML = head
    const root = page.document.body
    const h1 = root.querySelector('h1')!
    const button = root.querySelector('button')!
    const title = page.document.head.querySelector('title')!
    Object.assign(h1, { veneerMarker: 'from the server' })

    const instance = (await visitWithRehydration(createApp(), '/', {
      ...browser,
      rootElement: root,
    })) as { destroy(): void }

    // Rehydration keeps each server node: the checks of identity read the DOM.
    expect(root.querySelector('h1')).toBe(h1)
    expect(Reflect.get(h1, 'veneerMarker')).toBe('from the server')
    expect(root.querySelector('button')).toBe(button)
    expect(page.document.head.querySelector('title')).toBe(title)
    expect(page.document.head.querySelectorAll('title')).toHaveLength(1)
    // The markers are gone; the state script after the app stays.
    expect(root.innerHTML).not.toContain('%+b')
    expect(root.querySelector('#veneer-state')).not.toBeNull()
    const app = new MainHarness(harnessEnv(page))
    await app.count.should.equal(1)
    await app.heading.should.equal('Home')

    await app.press()
    await app.label.should.equal('Count 1')
    // The server button is the live one.
    expect(button.textContent).toBe('Count 1')
    instance.destroy()
  })

  it('renders as usual when the page has no markers', async () => {
    page = openPage('<script type="application/json" id="veneer-state">{}</script>')
    const root = page.document.body
    const instance = (await visitWithRehydration(createApp(), '/', {
      ...browser,
      rootElement: root,
    })) as { destroy(): void }
    const app = new MainHarness(harnessEnv(page))
    await app.heading.should.equal('Home')
    await app.count.should.equal(1)
    instance.destroy()
  })
})
