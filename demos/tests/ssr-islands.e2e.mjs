// The SSR and islands demo, end to end in Chromium: the explainer page of the site frames the demo,
// and each step of the explainer moves the demo. The demo runs from the build (`pnpm --filter
// veneer-demos build`), with the same function bundles as on Vercel.
//
//   node --test demos/tests/ssr-islands.e2e.mjs
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { serve as serveSite } from '../../scripts/site-links.mjs'
import { serveDemos } from '../serve.mjs'

const require = createRequire(import.meta.url)
const site = fileURLToPath(new URL('../../docs/site', import.meta.url))

let siteServer, demos, browser, explainer, siteOrigin
before(async () => {
  const served = await serveSite(site)
  siteServer = served.server
  siteOrigin = new URL(served.url).origin
  demos = await serveDemos({ parentOrigin: siteOrigin })
  // The test fulfills the explainer from a route, so Chromium does not know that it came from a
  // local address, and its Local Network Access check then blocks the frame on 127.0.0.1. On
  // the site, both pages are public, so the check does not apply there.
  browser = await require('playwright').chromium.launch({
    args: ['--disable-features=LocalNetworkAccessChecks'],
  })
  explainer = `${served.url}veneer/demos/ssr-islands/`
})
after(async () => {
  await browser?.close()
  await demos?.close()
  siteServer?.close()
})

/** Opens the explainer with its frame on the local demos, and collects the errors of the pages. */
async function open() {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => message.type() === 'error' && errors.push(message.text()))
  await page.route(explainer, async route => {
    const response = await route.fetch()
    const html = (await response.text()).replace(
      /data-demo-origin="[^"]*"/,
      `data-demo-origin="${demos.origin}"`,
    )
    await route.fulfill({ response, body: html })
  })
  await page.goto(explainer)
  return { page, errors }
}

const frameOf = page => page.frameLocator('iframe.demo-frame')

/** Clicks a step of the explainer, and waits until the demo says that it shows it. */
async function step(page, n) {
  await page.click(`.demo-steps [data-step="${n}"]`)
  await page.locator(`.demo-steps [data-step="${n}"][aria-current="step"]`).waitFor()
}

test('the demo sends its own frame-ancestors, so only the site can frame it', async () => {
  const response = await fetch(`${demos.origin}/ssr/1`)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-security-policy'), `frame-ancestors ${siteOrigin}`)
})

test('each step of the explainer moves the demo, and each step shows the real work', async () => {
  const { page, errors } = await open()
  const frame = frameOf(page)

  // Step 1: the host posts a RenderRequest to the sidecar and gets the RenderResult.
  await page.locator('.demo-steps [data-step="1"][aria-current="step"]').waitFor()
  await frame.locator('text=POST /api/render').waitFor()
  assert.match(await frame.locator('#request').textContent(), /"url": "\/ssr\/2"/)
  assert.match(await frame.locator('#result').textContent(), /"status": 200/)
  assert.match(await frame.locator('#result').textContent(), /Ship the spike/)

  // Step 2: the server HTML, and no Ember in the browser.
  await step(page, 2)
  await frame.locator('h1', { hasText: 'Ship the spike' }).waitFor()
  assert.equal(await frame.locator('[data-veneer-island]').count(), 0)
  await frame.locator('button.like').click()
  assert.equal(await frame.locator('button.like').textContent(), 'Like (0)')

  // Step 3: only the island boots. The click works there.
  await step(page, 3)
  await frame.locator('[data-veneer-island="PostLikes"][data-booted]').waitFor()
  await frame.locator('button.like').click()
  await frame.locator('button.like', { hasText: 'Like (1)' }).waitFor()

  // Step 4: rehydration keeps each server node, and the app is live.
  await step(page, 4)
  const kept = frame.locator('#kept')
  await kept.waitFor()
  const [keptNodes, allNodes] = (await kept.getAttribute('data-kept')).split('/').map(Number)
  assert.ok(allNodes > 5, `only ${allNodes} nodes`)
  assert.equal(keptNodes, allNodes)
  await frame.locator('button.like').click()
  await frame.locator('button.like', { hasText: 'Like (1)' }).waitFor()

  // Back to step 1 from the explainer.
  await step(page, 1)
  assert.deepEqual(errors, [])
  await page.close()
})

test('the demo also works alone, with its own step links', async () => {
  const page = await browser.newPage()
  await page.goto(`${demos.origin}/ssr/1`)
  await page.click('nav.demo-nav a[href="/ssr/3"]')
  await page.locator('[data-veneer-island="PostLikes"][data-booted]').waitFor()
  await page.close()
})

test('the explainer lists the code and the explanation of each step', async () => {
  const { page } = await open()
  for (const n of [1, 2, 3, 4]) {
    await step(page, n)
    const panel = page.locator(`.demo-explain[data-step="${n}"]`)
    assert.ok(await panel.isVisible(), `step ${n} shows its explanation`)
    assert.ok((await panel.locator('pre code').count()) >= 1, `step ${n} shows code`)
  }
  await page.close()
})
