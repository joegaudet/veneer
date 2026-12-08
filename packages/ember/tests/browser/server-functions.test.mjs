// A server function call from a real browser to a real Node host. `veneer functions` writes the
// typed module from the manifest of the fixtures, Vite bundles an app with a component that
// calls it with `serverAction`, and Chromium (Playwright) loads the page from a Node server. The
// server serves the functions of the fixtures with `createFunctionHandler` and
// `functionsMiddleware` of @veneer-ts/ssr, as the Express adapter does. `createComment` asks for
// a refresh: the server gives the props-only answer (`wantsProps`, `propsAnswer`) with a new
// prop and a new CSRF token. The form test renders a page with `<ServerForm>` through
// `createVeneerHost`, and posts it once with JavaScript and once with JavaScript off.
//
// Run it after `pnpm build`:
//   node --test packages/ember/tests/browser/server-functions.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { Buffer } from 'node:buffer'
import { createServer } from 'node:http'
import { createRequire, register } from 'node:module'
import { tmpdir } from 'node:os'
import process from 'node:process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const packages = fileURLToPath(new URL('../../../', import.meta.url))
const require = createRequire(import.meta.url)
// Node: the hooks of @veneer-ts/ssr resolve the bare Ember names to ember-source, so the form
// test renders its app in this process.
register(new URL(`${packages}ssr/dist/hooks.js`, 'file://'), {
  data: { base: new URL(`${packages}ssr/package.json`, 'file://').href },
})
const {
  createFunctionHandler,
  createVeneerHost,
  functionsMiddleware,
  propsAnswer,
  stateScript,
  wantsProps,
} = await import(`${packages}ssr/dist/index.js`)
const { createEmberRenderer } = await import(`${packages}ssr/dist/ember.js`)
// The six functions of the fixtures, with Zod. Node loads the TypeScript module itself.
const functions = await import(`${packages}ssr/tests/functions/fixture-functions.ts`)
const { bundle } = await import('./bundle.mjs')

/** Writes the typed module with the `veneer` CLI, and gives its path. */
function typedModule(folder) {
  const out = join(folder, 'server-functions.ts')
  const result = spawnSync(
    process.execPath,
    [
      `${packages}codemod/dist/cli.js`,
      'functions',
      `${packages}ssr/tests/fixtures/function-manifest.json`,
      '--out',
      out,
    ],
    { encoding: 'utf8' },
  )
  assert.equal(result.status, 0, result.stderr)
  return out
}

/**
 * The Node host: the page, the bundle, the props-only answer and the functions, on a free port
 * of 127.0.0.1. The page has the prop `comments: 2`, and the props-only answer `comments: 3`.
 */
async function startHost(code) {
  const html =
    '<!doctype html><html><head><title>Comments</title></head><body>\n' +
    '<div id="app"></div>\n' +
    `${stateScript({ url: '/', props: { comments: 2 }, csrf: 'token-1' })}\n` +
    '<script type="module" src="/app.js"></script></body></html>'
  const calls = []
  const refreshes = []
  const middleware = functionsMiddleware(createFunctionHandler({ functions }))
  const server = createServer((req, res) => {
    if (req.method === 'POST')
      calls.push({
        url: req.url,
        mark: req.headers['veneer-function'],
        csrf: req.headers['x-csrf-token'],
      })
    middleware(req, res, error => {
      if (error) {
        res.writeHead(500).end(String(error))
        return
      }
      if (wantsProps(req.headers.accept)) {
        refreshes.push({ url: req.url, accept: req.headers.accept })
        const answer = propsAnswer({ url: '/', props: { comments: 3 }, csrf: 'token-2' })
        res.writeHead(answer.status, answer.headers).end(answer.body)
        return
      }
      const script = req.url === '/app.js'
      res.writeHead(200, { 'content-type': script ? 'text/javascript' : 'text/html' })
      res.end(script ? code : html)
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return { url: `http://127.0.0.1:${port}/`, calls, refreshes, close: () => server.close() }
}

test(
  'a click calls the host, the page shows the refreshed prop with no reload, then a 422',
  { timeout: 120_000 },
  async () => {
    const folder = mkdtempSync(join(tmpdir(), 'veneer-functions-'))
    let host
    const { chromium } = require('playwright')
    const browser = await chromium.launch()
    try {
      const code = await bundle('functions-entry.mjs', {
        'veneer:server-functions': typedModule(folder),
        // The entry of the service that the app tree of the addon uses (app/services/veneer.js).
        '@veneer-ts/ember/services/veneer': `${packages}ember/dist/services/veneer.js`,
      })
      host = await startHost(code)
      const page = await browser.newPage()
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      await page.goto(host.url)
      await page.waitForFunction(() => globalThis.rendered !== undefined)
      assert.equal(await page.evaluate(() => globalThis.rendered), true)
      assert.equal(await page.textContent('.comments'), '2')
      // A reload would lose this value of the window.
      await page.evaluate(() => (globalThis.marker = 'no reload'))

      await page.click('#post')
      await page.waitForSelector('.value')
      assert.equal(await page.textContent('.value'), 'Comment 3: Hi')
      // The call resolves after the refresh, so the new prop is there.
      assert.equal(await page.textContent('.comments'), '3')
      assert.equal(await page.evaluate(() => globalThis.marker), 'no reload')
      assert.deepEqual(host.refreshes, [{ url: '/', accept: 'application/vnd.veneer.props+json' }])

      await page.click('#empty')
      await page.waitForSelector('.field')
      assert.equal(await page.textContent('.error'), 'Some fields are not valid.')
      assert.equal(await page.textContent('.field'), 'must have 1 character or more')
      // The last value stays after an error.
      assert.equal(await page.textContent('.value'), 'Comment 3: Hi')

      // The second call sends the CSRF token of the refresh.
      const call = { url: '/_veneer/fn/create-comment', mark: '1' }
      assert.deepEqual(host.calls, [
        { ...call, csrf: 'token-1' },
        { ...call, csrf: 'token-2' },
      ])
      assert.equal(host.refreshes.length, 1)
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
      host?.close()
      rmSync(folder, { recursive: true, force: true })
    }
  },
)

/**
 * The Node host of the form test: the real page path of a Node adapter (`createVeneerHost` with
 * the in-process renderer, so the page reads the `veneer-form` cookie) and the functions of the
 * fixtures, on a free port of 127.0.0.1. `posts` has the answer of each POST.
 */
async function startFormHost(code) {
  const { createApp } = await import('./form-app.mjs')
  const host = createVeneerHost({
    render: createEmberRenderer({ app: createApp }),
    rootId: 'app',
    assets: { scripts: ['/form.js'] },
  })
  const posts = []
  const middleware = functionsMiddleware(createFunctionHandler({ functions }))
  const server = createServer((req, res) => {
    // The handler gives its headers to `writeHead`, so `getHeader` does not see them.
    if (req.method === 'POST') {
      const chunks = []
      req.on('data', chunk => chunks.push(chunk))
      const writeHead = res.writeHead.bind(res)
      res.writeHead = (status, headers = {}) => {
        posts.push({
          body: Buffer.concat(chunks).toString('utf8'),
          status,
          mark: req.headers['veneer-function'],
          location: headers.location,
          cookie: headers['set-cookie'] !== undefined,
        })
        return writeHead(status, headers)
      }
    }
    middleware(req, res, error => {
      if (error) {
        res.writeHead(500).end(String(error))
        return
      }
      if (req.url === '/form.js') {
        res.writeHead(200, { 'content-type': 'text/javascript' }).end(code)
        return
      }
      host.page({ url: req.url, headers: req.headers }).then(
        answer => {
          if (answer.redirect)
            res.writeHead(answer.status, { ...answer.headers, location: answer.location }).end()
          else res.writeHead(answer.status, answer.headers).end(answer.html)
        },
        failure => res.writeHead(500).end(String(failure?.stack ?? failure)),
      )
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return { url: `http://127.0.0.1:${port}/`, posts, close: () => server.close() }
}

test(
  'a ServerForm posts with fetch with JavaScript, and as a plain form with no JavaScript',
  { timeout: 120_000 },
  async () => {
    let host
    const { chromium } = require('playwright')
    const browser = await chromium.launch()
    try {
      host = await startFormHost(
        await bundle('form-entry.mjs', {
          '@veneer-ts/ember/server-form': `${packages}ember/dist/server-form.js`,
        }),
      )

      // With JavaScript: fetch, the value, and no reload.
      const page = await browser.newPage()
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      await page.goto(host.url)
      await page.waitForFunction(() => globalThis.rendered !== undefined)
      assert.equal(await page.evaluate(() => globalThis.rendered), true)
      await page.evaluate(() => (globalThis.marker = 'no reload'))
      await page.fill('textarea', 'Hi')
      await page.click('button')
      await page.waitForSelector('.value')
      assert.equal(await page.textContent('.value'), 'Comment 3: Hi')
      assert.equal(await page.evaluate(() => globalThis.marker), 'no reload')
      assert.deepEqual(host.posts, [
        // The hidden field that the client rendered, the field of the page and the textarea.
        {
          body: '_veneer_return=%2F&post-id=1&body=Hi',
          status: 200,
          mark: '1',
          location: undefined,
          cookie: false,
        },
      ])
      assert.deepEqual(errors, [])
      host.posts.length = 0

      // With no JavaScript: the browser posts the form, the host answers 303 with the cookie,
      // and the page after the redirect shows the error of the 422 from the cookie state.
      const context = await browser.newContext({ javaScriptEnabled: false })
      const plain = await context.newPage()
      await plain.goto(host.url)
      assert.equal(await plain.getAttribute('form', 'action'), '/_veneer/fn/create-comment')
      assert.equal(await plain.getAttribute('input[name="_veneer_return"]', 'value'), '/')
      await plain.click('button')
      await plain.waitForSelector('.field')
      assert.deepEqual(host.posts, [
        {
          body: '_veneer_return=%2F&post-id=1&body=',
          status: 303,
          mark: undefined,
          location: '/',
          cookie: true,
        },
      ])
      assert.equal(await plain.textContent('.error'), 'Some fields are not valid.')
      assert.equal(await plain.textContent('.field'), 'must have 1 character or more')
      // The page deleted the cookie, so the next page shows no error.
      assert.deepEqual(await context.cookies(), [])
      await plain.reload()
      assert.equal(await plain.locator('.field').count(), 0)
      await context.close()
    } finally {
      await browser.close()
      host?.close()
    }
  },
)
