// The args and context demo, end to end in Chromium: withArgs on the server and in the browser,
// and createContext of RFC 1200, which only the patched @veneer-ts/ember-source has. The context
// sidecar of the build renders with that package.
//
//   node --test demos/tests/args-context.e2e.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { frameOf, step, useDemo } from './harness.mjs'

const demo = useDemo('args-context')

test('the context sidecar renders only with the token of the host', async () => {
  const response = await fetch(`${demo.demos.origin}/api/context/render`, {
    method: 'POST',
    body: JSON.stringify({ url: '/context/theme', props: {} }),
  })
  assert.equal(response.status, 401)
})

test('each step shows withArgs and createContext at work', async () => {
  const { page, errors } = await demo.open()
  const frame = frameOf(page)
  const text = selector => frame.locator(selector).textContent()

  // Step 1: withArgs gives each key of an object as a named arg. The invocation arg wins.
  await page.locator('.demo-steps [data-step="1"][aria-current="step"]').waitFor()
  assert.match(await text('#spread'), /size: small/)
  assert.match(await text('#spread'), /tone: info/)
  assert.match(await text('#spread'), /extra: x/)

  // Step 2: in an island, a change to the object renders the card again.
  await step(page, 2)
  await frame.locator('[data-veneer-island="OptionsCard"][data-booted]').waitFor()
  assert.match(await text('#card'), /size: small/)
  await frame.locator('button.toggle').click()
  await frame.locator('#card', { hasText: 'size: large' }).waitFor()

  // Step 3: a Provide gives the theme to the toolbar, with no arg. The patched package renders it.
  await step(page, 3)
  assert.match(await text('#theme'), /Toolbar: dark/)
  assert.match(await text('#ember'), /@veneer-ts\/ember-source 7\.4\.2-veneer\.\d+/)

  // Step 4: the nearest Provide wins.
  await step(page, 4)
  assert.match(await text('#nested'), /Toolbar: dark/)
  assert.match(await text('#nested'), /Menu: light/)

  // The request window shows the call to the context sidecar.
  const render = page.locator('.demo-log .demo-log-entry').filter({
    has: page.locator('.demo-log-request-line', { hasText: 'POST /api/context/render' }),
  })
  await render.first().waitFor()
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
