// The server functions demo, end to end in Chromium: the manifest and the typed module that the
// build writes with the `veneer` CLI, a call from an Ember component with `serverAction`, a 422
// with a message for each field, the refresh of the page props with no reload, and the same
// function as a plain form post with JavaScript off (303).
//
//   node --test demos/tests/server-functions.e2e.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { frameOf, step, useDemo } from './harness.mjs'

const demo = useDemo('server-functions')

// Chromium writes a console error for each answer with a 4xx status. Step 3 gets a 422 on
// purpose.
const real = errors => errors.filter(error => !/status of 422/.test(error))

/** The frame of the demo as a Playwright Frame, to read the window of the page. */
const demoFrame = page => page.frames().find(frame => frame.url().includes('/fn/'))

test('behind an HTTPS proxy (Vercel), a call from the https:// origin passes the Origin check', async () => {
  const { host } = new URL(demo.demos.origin)
  const headers = { 'x-forwarded-proto': 'https' }
  const call = await fetch(`${demo.demos.origin}/_veneer/fn/create-comment`, {
    method: 'POST',
    headers: {
      ...headers,
      origin: `https://${host}`,
      'veneer-function': '1',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ args: { 'post-id': 42, body: 'x' } }),
  })
  assert.equal(call.status, 200)
  assert.match(call.headers.get('set-cookie'), /Secure/)
  assert.equal((await fetch(`${demo.demos.origin}/fn/2`, { headers })).status, 200)
})

test('each step shows the real work of a server function', async () => {
  const { page, errors } = await demo.open()
  const frame = frameOf(page)
  const entries = page.locator('.demo-log .demo-log-entry')
  const line = (request, status) =>
    entries
      .filter({ has: page.locator('.demo-log-request-line', { hasText: request }) })
      .filter({ has: page.locator('.demo-log-status', { hasText: String(status) }) })
  const count = async () => Number((await frame.locator('#count').textContent()).match(/\d+/)[0])

  // Step 1: the manifest that `veneer manifest` wrote, and the module of `veneer functions`.
  await page.locator('.demo-steps [data-step="1"][aria-current="step"]').waitFor()
  assert.match(await frame.locator('#manifest').textContent(), /"name": "create-comment"/)
  assert.match(await frame.locator('#manifest').textContent(), /"post-id"/)
  assert.match(await frame.locator('#module').textContent(), /export const createComment/)

  // Step 2: the component calls the function. The answer has the value, and the list updates.
  await step(page, 2)
  await frame.locator('main[data-booted]').waitFor()
  const before = await count()
  await frame.locator('#body').fill('Hello from step 2')
  await frame.locator('#post').click()
  await frame.locator('#value', { hasText: 'Hello from step 2' }).waitFor()
  await frame.locator('#comments li', { hasText: 'Hello from step 2' }).waitFor()
  assert.equal(await count(), before + 1)
  const call = line('POST /_veneer/fn/create-comment', 200)
  await call.waitFor()
  await call.locator('summary').click()
  assert.match(await call.locator('.demo-log-request').textContent(), /"post-id":42/)
  assert.match(await call.locator('.demo-log-response').textContent(), /"refresh":true/)

  // Step 3: no text. The schema of the host refuses the args: 422, with a message for the field.
  await step(page, 3)
  await frame.locator('main[data-booted]').waitFor()
  await frame.locator('#post').click()
  await frame.locator('#error', { hasText: 'Some fields are not valid.' }).waitFor()
  assert.match(await frame.locator('#fields').textContent(), /body/)
  const refused = line('POST /_veneer/fn/create-comment', 422)
  await refused.waitFor()
  await refused.locator('summary').click()
  assert.match(await refused.locator('.demo-log-response').textContent(), /"kind":"invalid"/)

  // Step 4: the refresh loads the props of the page as JSON, and the page does not load again.
  await step(page, 4)
  await frame.locator('main[data-booted]').waitFor()
  await demoFrame(page).evaluate(() => (window.notReloaded = true))
  const now = await count()
  await frame.locator('#body').fill('Hello from step 4')
  await frame.locator('#post').click()
  await frame.locator('#comments li', { hasText: 'Hello from step 4' }).waitFor()
  assert.equal(await count(), now + 1)
  assert.equal(await demoFrame(page).evaluate(() => window.notReloaded), true)
  const props = line('GET /fn/4', 200).filter({ has: page.locator('[data-from="browser"]') })
  await props.last().waitFor()
  await props.last().locator('summary').click()
  assert.match(
    await props.last().locator('.demo-log-request').textContent(),
    /application\/vnd\.veneer\.props\+json/,
  )
  assert.match(await props.last().locator('.demo-log-response').textContent(), /Hello from step 4/)

  // Step 5: no Ember script. The form of the server render posts, and the host answers 303.
  await step(page, 5)
  await frame.locator('form textarea[name="body"]').fill('Hello from step 5')
  await frame.locator('form button[type="submit"]').click()
  await frame.locator('#comments li', { hasText: 'Hello from step 5' }).waitFor()
  await line('POST /_veneer/fn/create-comment', 303).waitFor()

  assert.deepEqual(real(errors), [])
  await page.close()
})

test('with JavaScript off, the form posts, and a refusal comes back in the page', async () => {
  const context = await demo.browser.browser().newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto(`${demo.demos.origin}/fn/5`)
  const post = () =>
    page.waitForResponse(
      response => response.request().method() === 'POST' && response.url().includes('/_veneer/fn/'),
    )

  // No text: the host answers 303 to the page, and the page shows the message of the field.
  let answer = post()
  await page.click('form button[type="submit"]')
  assert.equal((await answer).status(), 303)
  assert.equal((await answer).headers()['location'], '/fn/5')
  await page.locator('.field-error').waitFor()

  // Text: the host runs the function, then answers 303 to the page with the new comment.
  answer = post()
  await page.fill('form textarea[name="body"]', 'Hello with no JavaScript')
  await page.click('form button[type="submit"]')
  assert.equal((await answer).status(), 303)
  await page.locator('#comments li', { hasText: 'Hello with no JavaScript' }).waitFor()
  assert.equal(await page.locator('.field-error').count(), 0)
  await context.close()
})

test('the explainer shows the code and the explanation of each step, and a tab for each host', async () => {
  const { page } = await demo.open()
  const steps = [1, 2, 3, 4, 5]
  for (const n of steps) {
    await step(page, n)
    const panel = page.locator(`.demo-explain[data-step="${n}"]`)
    assert.ok(await panel.isVisible(), `step ${n} shows its explanation`)
    for (const other of steps.filter(m => m !== n))
      assert.ok(
        await page.locator(`.demo-explain[data-step="${other}"]`).isHidden(),
        `step ${n} hides the explanation of step ${other}`,
      )
    assert.ok((await panel.locator('pre code').count()) >= 1, `step ${n} shows code`)
  }

  // Step 1: a tab for each host. A click shows the declaration of that host only.
  await step(page, 1)
  const tabs = page.locator('.demo-explain[data-step="1"] [role="tab"]')
  assert.equal(await tabs.count(), 12)
  await page.click('[role="tab"]:has-text("Django")')
  const shown = page.locator('.demo-explain[data-step="1"] [role="tabpanel"]:visible')
  assert.equal(await shown.count(), 1)
  assert.match(await shown.textContent(), /@veneer_django\.function/)
  await page.click('[role="tab"]:has-text("Laravel")')
  assert.match(await shown.textContent(), /Veneer::function\('create_comment'/)
  assert.equal(
    await page.locator('[role="tab"]:has-text("Laravel")').getAttribute('aria-selected'),
    'true',
  )
  await page.close()
})
