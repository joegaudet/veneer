// The SSR and islands demo, end to end in Chromium: the explainer page of the site frames the demo,
// and each step of the explainer moves the demo. The demo runs from the build (`pnpm --filter
// veneer-demos build`), with the same function bundles as on Vercel.
//
//   node --test demos/tests/ssr-islands.e2e.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { frameOf, step, useDemo } from './harness.mjs'

const demo = useDemo('ssr-islands')
const open = () => demo.open()

test('the demo sends its own frame-ancestors, so only the site can frame it', async () => {
  const response = await fetch(`${demo.demos.origin}/ssr/1`)
  assert.equal(response.status, 200)
  assert.equal(
    response.headers.get('content-security-policy'),
    `frame-ancestors ${demo.siteOrigin}`,
  )
})

test('the public sidecar renders only with the token of the host', async () => {
  const body = JSON.stringify({ url: '/ssr/2', props: {} })
  const post = headers =>
    fetch(`${demo.demos.origin}/api/render`, { method: 'POST', body, headers })
  const none = await post({ 'content-type': 'application/json' })
  assert.equal(none.status, 401)
  assert.equal(none.headers.get('www-authenticate'), 'Bearer')
  const wrong = await post({ authorization: `Bearer ${'x'.repeat(64)}` })
  assert.equal(wrong.status, 401)
  assert.equal((await fetch(`${demo.demos.origin}/api/health`)).status, 200)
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

test('the request window beside the demo shows each request of the step and its answer', async () => {
  const { page, errors } = await demo.open()
  const entries = page.locator('.demo-log .demo-log-entry')
  // The request line only: the answer of a page has its HTML, with the paths of its scripts.
  const line = (from, to, request) =>
    entries
      .filter({ has: page.locator(`[data-from="${from}"][data-to="${to}"]`) })
      .filter({ has: page.locator('.demo-log-request-line', { hasText: request }) })

  // Step 2: the browser asks the host for the page, and the host asks the sidecar for the HTML.
  await step(page, 2)
  await line('browser', 'host', 'GET /ssr/2').waitFor()
  const render = line('host', 'sidecar', 'POST /api/render')
  await render.waitFor()
  assert.match(await render.textContent(), /200/)
  await render.locator('summary').click()
  assert.match(await render.locator('.demo-log-request').textContent(), /"url": "\/ssr\/2"/)
  assert.match(await render.locator('.demo-log-response').textContent(), /Ship the spike/)

  // Step 2 has no Ember in the browser: one small script, which only talks to the explainer.
  const scripts = entries.filter({
    has: page.locator('.demo-log-request-line', { hasText: /^GET \/ssr\/assets\/.*\.js$/ }),
  })
  assert.deepEqual(await scripts.locator('.demo-log-request-line').allTextContents(), [
    'GET /ssr/assets/framed.js',
  ])

  // Step 3: the host asks the sidecar for the island, and only then the browser loads Ember.
  await step(page, 3)
  await line('host', 'sidecar', 'POST /api/island').waitFor()
  await line('browser', 'host', '/ssr/assets/islands.js').waitFor()
  assert.equal(await line('host', 'sidecar', 'POST /api/render').count(), 0)

  // The window never shows the token of the sidecar.
  const text = await page.locator('.demo-log').textContent()
  assert.doesNotMatch(text, new RegExp(process.env['VENEER_SIDECAR_TOKEN']))
  assert.doesNotMatch(text, /Bearer/)
  assert.deepEqual(errors, [])
  await page.close()
})

test('the demo also works alone, with its own step links', async () => {
  const page = await demo.browser.newPage()
  await page.goto(`${demo.demos.origin}/ssr/1`)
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
    for (const other of [1, 2, 3, 4].filter(m => m !== n))
      assert.ok(
        await page.locator(`.demo-explain[data-step="${other}"]`).isHidden(),
        `step ${n} hides the explanation of step ${other}`,
      )
    assert.ok((await panel.locator('pre code').count()) >= 1, `step ${n} shows code`)
  }
  await page.close()
})
