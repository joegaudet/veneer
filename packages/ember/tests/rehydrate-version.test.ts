import { afterEach, describe, expect, it, vi } from 'vitest'
import Application from '@ember/application'
import EmberRouter from '@ember/routing/router'
import { template } from '@ember/template-compiler/runtime'
import { createEmberRenderer } from '@veneer-ts/ssr/ember'
import { renderRequest } from '@veneer-ts/test-support'
import { visitWithRehydration } from '@veneer-ts/ember'
import { openPage, type Page } from './support/dom'
import { harnessEnv } from './support/harness-env'
import { MainHarness } from './support/harnesses'

// A version of Ember that the shim does not support.
vi.mock('@ember/version', () => ({ VERSION: '7.5.0' }))

class Router extends EmberRouter {
  override location = 'none'
  override rootURL = '/'
}
Router.map(function () {})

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
  app.register('router:main', Router)
  app.register('template:application', template('<main><h1>Home</h1></main>'))
  return app
}

let page: Page | undefined
afterEach(async () => {
  await page?.close()
  page = undefined
  vi.restoreAllMocks()
})

describe('visitWithRehydration on a version that the shim does not support', () => {
  it('removes the server DOM, renders again, and says why', async () => {
    const { body } = await createEmberRenderer({ app: createApp, rehydrate: true })(
      renderRequest({ url: '/' }),
    )
    page = openPage(`${body}<script type="application/json" id="veneer-state">{}</script>`)
    const root = page.document.body
    const server = root.querySelector('h1')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    const instance = (await visitWithRehydration(createApp(), '/', {
      isBrowser: true,
      isInteractive: true,
      location: 'none',
      rootElement: root,
    })) as { destroy(): void }

    expect(warn).toHaveBeenCalledWith(
      'veneer: rehydration supports ember-source 7.4.x, not 7.5.0. The app renders again.',
    )
    const app = new MainHarness(harnessEnv(page))
    await app.headings.should.equal(1)
    await app.heading.should.equal('Home')
    // A new node: the server DOM is gone.
    expect(root.querySelector('h1')).not.toBe(server)
    expect(root.innerHTML).not.toContain('%+b')
    expect(root.querySelector('#veneer-state')).not.toBeNull()
    instance.destroy()
  })
})
