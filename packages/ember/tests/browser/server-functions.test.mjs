// A server function call from a real browser to a real Node host. `veneer functions` writes the
// typed module from the manifest of the fixtures, Vite bundles an app with a component that
// calls it with `serverAction`, and Chromium (Playwright) loads the page from a Node server. The
// server serves the functions of the fixtures with `createFunctionHandler` and
// `functionsMiddleware` of @veneer-ts/ssr, as the Express adapter does. `createComment` asks for
// a refresh: the server gives the props-only answer (`wantsProps`, `propsAnswer`) with a new
// prop and a new CSRF token.
//
// Run it after `pnpm build`:
//   node --test packages/ember/tests/browser/server-functions.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import process from 'node:process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const packages = fileURLToPath(new URL('../../../', import.meta.url))
const require = createRequire(import.meta.url)
const { createFunctionHandler, functionsMiddleware, propsAnswer, stateScript, wantsProps } =
  await import(`${packages}ssr/dist/index.js`)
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
