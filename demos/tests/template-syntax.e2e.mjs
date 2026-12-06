// The template syntax demo, end to end in Chromium: the Veneer source, the stock Ember template
// that the compiler writes, the live result, and the codemod in both directions.
//
//   node --test demos/tests/template-syntax.e2e.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { frameOf, step, useDemo } from './harness.mjs'

const demo = useDemo('template-syntax')

test('each step shows the real output of the compiler and the codemod', async () => {
  const { page, errors } = await demo.open()
  const frame = frameOf(page)
  const text = async selector => frame.locator(selector).textContent()

  // Step 1: the Veneer source, rendered on the server.
  await page.locator('.demo-steps [data-step="1"][aria-current="step"]').waitFor()
  assert.match(await text('#source'), /@tags=\{\{\["ember" "ssr"\]\}\}/)
  assert.match(await text('#result'), /Tags: ember, ssr/)
  assert.match(await text('#result'), /Hello Tom \(en\)/)
  assert.match(await text('#result'), /3 new/)

  // Step 2: the stock Ember template that the compiler gives Ember. Same result.
  await step(page, 2)
  assert.match(await text('#compiled'), /@tags=\{\{array "ember" "ssr"\}\}/)
  assert.match(await text('#compiled'), /\{\{hash name="Tom" lang="en"\}\}/)
  assert.match(await text('#compiled'), /\{\{concat this\.state\.count " new"\}\}/)
  assert.match(await text('#result'), /3 new/)

  // Step 3: the island boots, and the template string is reactive.
  await step(page, 3)
  await frame.locator('[data-veneer-island="SyntaxDemo"][data-booted]').waitFor()
  await frame.locator('button.add').click()
  await frame.locator('#result', { hasText: '4 new' }).waitFor()

  // Step 4: `veneer adopt` writes the literals into a stock file; `veneer eject` writes it back.
  await step(page, 4)
  assert.match(await text('#stock'), /\{\{array "ember" "ssr"\}\}/)
  assert.match(await text('#adopted'), /\{\{\["ember", "ssr"\]\}\}/)
  assert.doesNotMatch(await text('#adopted'), /import \{ array, hash \}/)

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
