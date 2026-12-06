// The typed routing demo, end to end in Chromium: the query params of a URL as typed values, a bad
// value in stock Ember and with the package, the links of the typed router, and the type error of
// a wrong route name, which tsc gives at build time.
//
//   node --test demos/tests/typed-routing.e2e.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { frameOf, step, useDemo } from './harness.mjs'

const demo = useDemo('typed-routing')

test('each step shows the real work of the query params and the typed router', async () => {
  const { page, errors } = await demo.open()
  const frame = frameOf(page)
  const text = selector => frame.locator(selector).textContent()

  // Step 1: Ember renders the URL with the query params of the package, as typed values.
  await page.locator('.demo-steps [data-step="1"][aria-current="step"]').waitFor()
  assert.match(await text('#url'), /\/routing\/catalog\?page=2&tags=ember/)
  assert.match(await text('#values'), /page\s*2\s*number/)
  assert.match(await text('#values'), /tags\s*\["ember"\]\s*array/)

  // Step 2: the same bad value, in stock Ember and with the package.
  await step(page, 2)
  assert.match(await text('#stock'), /page\s*NaN\s*number/)
  assert.match(await text('#veneer'), /page\s*1\s*number/)

  // Step 3: the URLs that the typed router gives, from the router service of Ember.
  await step(page, 3)
  assert.match(await text('#links'), /\/routing\/archive\/2026\/12/)
  assert.match(await text('#links'), /\/routing\/posts\/42\/comments\/7/)

  // Step 4: the route types that veneer-routes wrote, and the error that tsc gives.
  await step(page, 4)
  assert.match(await text('#types'), /'post\.comment'/)
  assert.match(await text('#tsc'), /error TS\d+:/)
  assert.match(await text('#tsc'), /post\.coment/)

  // The request window has the render call of the host for this step.
  await step(page, 1)
  const render = page
    .locator('.demo-log .demo-log-entry')
    .filter({ has: page.locator('.demo-log-request-line', { hasText: 'POST /api/render' }) })
  await render.first().locator('summary').click()
  assert.match(
    await render.first().locator('.demo-log-request').textContent(),
    /\/routing\/catalog\?page=2&tags=ember/,
  )
  assert.deepEqual(errors, [])
  await page.close()
})

test('the explainer shows the code and the explanation of each step', async () => {
  const { page } = await demo.open()
  for (const n of [1, 2, 3, 4]) {
    await step(page, n)
    const panel = page.locator(`.demo-explain[data-step="${n}"]`)
    assert.ok(await panel.isVisible(), `step ${n} shows its explanation`)
    for (const other of [1, 2, 3, 4].filter(m => m !== n))
      assert.ok(
        await page.locator(`.demo-explain[data-step="${other}"]`).isHidden(),
        `step ${n} hides the explanation of step ${other}`,
      )
    assert.ok((await panel.locator('pre code').count()) >= 1, `step ${n} shows code`)
  }
  await page.close()
})
