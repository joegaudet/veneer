// Rehydration in a real browser. Node renders the app with `rehydrate: true`, Vite bundles the
// same app, and Chromium (Playwright) boots it with `visitWithRehydration` against the server DOM.
//
// Run it after the build of @veneer-ts/ssr and @veneer-ts/ember:
//   node --test packages/ember/tests/browser/rehydrate.test.mjs
// It needs Playwright and Chromium on the machine. Vitest does not run it (it is not a .test.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire, register } from 'node:module'
import { fileURLToPath } from 'node:url'
import { configure } from '@harnessed-ts/core'
import { pw } from '@harnessed-ts/playwright'
import '@harnessed-ts/should/register'
import { MainHarness, VENEER_TEST_IDS } from '../support/harnesses.ts'

configure(VENEER_TEST_IDS)

const packages = fileURLToPath(new URL('../../../', import.meta.url))
const require = createRequire(import.meta.url)

// Node: the hooks of @veneer-ts/ssr resolve the bare Ember names to ember-source.
const ssrPackage = `${packages}ssr/package.json`
register(new URL(`${packages}ssr/dist/hooks.js`, 'file://'), {
  data: { base: new URL(ssrPackage, 'file://').href },
})
const { createEmberRenderer } = await import(`${packages}ssr/dist/ember.js`)
const { stateScript } = await import(`${packages}ssr/dist/index.js`)
const { bundle } = await import('./bundle.mjs')

test('the browser keeps the server DOM, and the app is live', { timeout: 120_000 }, async () => {
  const { createApp } = await import('./app.mjs')
  const render = createEmberRenderer({ app: createApp, rehydrate: true })
  const result = await render({ url: '/', headers: {}, props: {} })
  assert.equal(result.status, 200)
  assert.match(result.body, /^<!--%\+b:0%-->/)
  assert.equal(result.head, '<title data-veneer-head>Count 0</title>')

  const code = await bundle('entry.mjs')
  // The layout of the Rails and Django hosts: the body of the app, then the state tag.
  const html =
    `<!doctype html><html><head>${result.head}</head><body>\n` +
    `${result.body}\n${stateScript(result.state)}\n` +
    '<script type="module" src="/app.js"></script></body></html>'

  const { chromium } = require('playwright')
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => message.type() === 'error' && errors.push(message.text()))
    await page.route('http://veneer.test/**', route =>
      route.request().url().endsWith('/app.js')
        ? route.fulfill({ contentType: 'text/javascript', body: code })
        : route.fulfill({ contentType: 'text/html', body: html }),
    )
    await page.goto('http://veneer.test/')
    assert.equal(await page.evaluate(() => globalThis.booted), 'booted')

    const app = new MainHarness(pw(page))
    await app.count.should.equal(1)
    await app.heading.should.equal('Home')

    // Rehydration keeps each server node: the checks of identity read the DOM.
    const kept = await page.evaluate(() => ({
      h1: globalThis.document.querySelector('h1') === globalThis.server.h1,
      marker: globalThis.document.querySelector('h1').veneerMarker,
      button: globalThis.document.querySelector('button') === globalThis.server.button,
      title: globalThis.document.querySelector('title') === globalThis.server.title,
      titles: globalThis.document.querySelectorAll('title').length,
      markers: globalThis.document.body.innerHTML.includes('%+b'),
      state: globalThis.document.getElementById('veneer-state') !== null,
    }))
    assert.deepEqual(kept, {
      h1: true,
      marker: 'from the server',
      button: true,
      title: true,
      titles: 1,
      markers: false,
      state: true,
    })

    await app.press()
    await page.waitForFunction(() => globalThis.document.title === 'Count 1')
    await app.label.should.equal('Count 1')
    const same = await page.evaluate(
      () => globalThis.document.querySelector('button') === globalThis.server.button,
    )
    assert.equal(same, true)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
})
