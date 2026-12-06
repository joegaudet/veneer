// The Node side of the runtime tests (`pnpm test:edge`). It starts the real `veneer-sidecar` CLI
// with the tiny host app (`../host/sidecar.mjs`), and a recorder between the app in the runtime
// and the sidecar. Then it starts the app in each runtime, sends the same requests to it, and
// compares each answer with the answer of a Node host (`createVeneerHost` and the sidecar
// client in this process).
//
// The routes of each app in a runtime (`packages/hono/tests/runtimes/app.mjs` and
// `packages/next/tests/runtimes/edge.mjs`):
//
// - GET /runtime: the name and the version of the runtime, as the runtime gives them.
// - GET /warnings: the warnings of the logger, as JSON.
// - GET /globals: the type of the Node globals `Buffer`, `require` and `setImmediate`, as JSON.
// - GET /islands/NAME: `<section>ISLAND</section>`, with the props ISLAND_PROPS.
// - GET /down/...: the same routes, with a sidecar client to a closed port.
// - GET /token/...: the same routes, with a sidecar that needs a token, and the token of the
//   env var VENEER_TOKEN. /token-none/... has no token, and /token-wrong/... has WRONG_TOKEN.
// - GET each other path: the page, with the props PAGE_PROPS.
// - An error: status 500 and the text `caught NAME: MESSAGE`.
//
// It reads the builds: run `pnpm build` first. When a runtime is missing, its tests fail.
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { basename, dirname, join } from 'node:path'
import process from 'node:process'
import { after, before, describe, it } from 'node:test'
import { clearTimeout, setTimeout } from 'node:timers'
import { fileURLToPath, URL } from 'node:url'
import { EdgeRuntime, runServer } from 'edge-runtime'
import { build } from 'esbuild'
import { Miniflare } from 'miniflare'
import {
  ACCEPT_LANGUAGE,
  ISLAND_PROPS,
  OPTIONS,
  PAGE_PROPS,
  REQUEST_HEADERS,
  WRONG_TOKEN,
} from './fixtures.mjs'

/** The token of the sidecar of the token tests. */
const TOKEN = 'runtime-test-token-0123456789abcdef'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const ssr = join(root, 'packages/ssr')
const fromRoot = createRequire(join(root, 'package.json'))

/** The version of a tool in the devDependencies of the root package.json. */
export function pinned(name) {
  const { devDependencies } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  assert.ok(devDependencies[name], `${name} is not a devDependency of the root package.json`)
  return devDependencies[name]
}

function installed(name, find) {
  try {
    return find()
  } catch (error) {
    throw new Error(`${name} is not installed: run pnpm install. ${error.message}`, {
      cause: error,
    })
  }
}

/** The binary of the `bun` devDependency. Its build script puts the binary in `bin/`. */
export function bunBinary() {
  const path = installed('bun', () => {
    const manifest = fromRoot.resolve('bun/package.json')
    const bin = join(dirname(manifest), JSON.parse(readFileSync(manifest, 'utf8')).bin.bun)
    execFileSync(bin, ['--version'], { stdio: 'pipe' })
    return bin
  })
  const version = execFileSync(path, ['--version'], { encoding: 'utf8' }).trim()
  assert.equal(version, pinned('bun'), 'the bun binary has a different version')
  return path
}

/**
 * The binary of the `deno` devDependency. `runInstall()` of the package finds the binary of the
 * platform package (`@deno/linux-x64-glibc` and others), as its `bin.cjs` does.
 */
export function denoBinary() {
  const path = installed('deno', () => fromRoot('deno/install_api.cjs').runInstall())
  const version = execFileSync(path, ['--version'], { encoding: 'utf8' }).split(/\s+/)[1]
  assert.equal(version, pinned('deno'), 'the deno binary has a different version')
  return path
}

/** Starts a server process, and waits for the line `listening on URL` on its stdout. */
export async function startProcess(command, args, env = {}) {
  const child = spawn(command, args, {
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let stdout = ''
  let stderr = ''
  child.stderr.setEncoding('utf8').on('data', chunk => (stderr += chunk))
  const url = await new Promise((resolve, reject) => {
    let settled = false
    const fail = reason => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      child.kill('SIGKILL')
      const name = `${basename(command)} ${args.map(arg => basename(arg)).join(' ')}`
      reject(new Error(`${name} ${reason}\n${stderr}`))
    }
    const timer = setTimeout(() => fail('did not start in 60 s'), 60_000)
    child.on('error', error => fail(`did not start: ${error.message}`))
    child.on('exit', code => fail(`stopped with the code ${code}`))
    child.stdout.setEncoding('utf8').on('data', chunk => {
      stdout += chunk
      const match = /listening on (http:\/\/\S+)/.exec(stdout)
      if (match && !settled) {
        settled = true
        clearTimeout(timer)
        resolve(match[1])
      }
    })
  })
  return { url, stop: () => stopProcess(child) }
}

function stopProcess(child) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve()
  return new Promise(resolve => {
    const timer = setTimeout(() => child.kill('SIGKILL'), 5000)
    child.once('exit', () => {
      clearTimeout(timer)
      resolve()
    })
    child.kill('SIGTERM')
  })
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`))
  })
}

function close(server) {
  server.closeAllConnections()
  return new Promise(resolve => server.close(() => resolve()))
}

/** A URL with no server: the sidecar does not run. */
async function closedUrl() {
  const server = createServer()
  const url = await listen(server)
  await close(server)
  return url
}

/**
 * A proxy in front of the sidecar. It records the path and the JSON body of each request, so a
 * test can read what the app in the runtime sent: the URL, the headers and the props.
 */
async function startRecorder(target) {
  const records = []
  const server = createServer((request, response) => {
    const chunks = []
    request.on('data', chunk => chunks.push(chunk))
    request.on('end', async () => {
      try {
        const body = Buffer.concat(chunks).toString('utf8')
        records.push({ path: request.url, body: body === '' ? null : JSON.parse(body) })
        const answer = await globalThis.fetch(new URL(request.url, target), {
          method: request.method,
          headers: { 'content-type': 'application/json' },
          body: request.method === 'POST' ? body : undefined,
        })
        response.writeHead(answer.status, {
          'content-type': answer.headers.get('content-type') ?? 'text/plain',
        })
        response.end(await answer.text())
      } catch (error) {
        response.writeHead(502, { 'content-type': 'text/plain' })
        response.end(`the recorder failed: ${error.message}`)
      }
    })
  })
  const url = await listen(server)
  return { url, records, stop: () => close(server) }
}

/** Bundles an entry for a runtime with no Node API. A Node built-in makes the build fail. */
export async function bundle(entry, { format, conditions, define = {} }) {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format,
    platform: 'neutral',
    conditions,
    mainFields: ['module', 'main'],
    define,
    logLevel: 'silent',
  })
  return result.outputFiles[0].text
}

/**
 * Starts a Worker in workerd, with Miniflare, on a port of its own. The Worker has the bindings
 * of `env` and no compatibility flag: so it has no Node API (no `nodejs_compat`).
 * Miniflare API: https://developers.cloudflare.com/workers/testing/miniflare/
 */
export async function startWorkerd(entry, env) {
  const script = await bundle(entry, {
    format: 'esm',
    conditions: ['workerd', 'worker', 'browser'],
  })
  const miniflare = new Miniflare({
    modules: true,
    script,
    compatibilityDate: '2026-07-01',
    bindings: env,
    host: '127.0.0.1',
    port: 0,
  })
  const url = await miniflare.ready
  return { url: url.href, stop: () => miniflare.dispose() }
}

/**
 * Starts a service worker script in the Vercel Edge runtime (`edge-runtime`), on a port of its
 * own. The context gets `process.env`, as the edge sandbox of Next.js gives it
 * (`next/dist/server/web/sandbox/context.js`, `createProcessPolyfill`): an object with `env`
 * only. `define` replaces names at build time, as the edge compiler of Next.js does.
 */
export async function startEdgeRuntime(entry, env, define = {}) {
  const initialCode = await bundle(entry, {
    format: 'iife',
    conditions: ['edge-light', 'worker', 'browser'],
    define,
  })
  const runtime = new EdgeRuntime({
    initialCode,
    extend: context => Object.assign(context, { process: { env } }),
  })
  const server = await runServer({ runtime, port: 0, host: '127.0.0.1' })
  return { url: server.url, stop: () => server.close() }
}

/**
 * The answers of a Node host with the same sidecar: the runtimes must give the same bytes. The
 * fallback comes from `fallbackPageHtml()` and `islandMarkup()`, the shapes of the contract.
 */
async function expectations(sidecarUrl, tokenUrl) {
  const { createSidecarClient, createVeneerHost, fallbackPageHtml, islandMarkup } =
    await import('../../dist/index.js')
  const host = (url, token) => {
    const { render, renderIsland } = createSidecarClient({ url, token })
    return createVeneerHost({ render, renderIsland, ...OPTIONS, logger: { warn() {} } })
  }
  const live = host(sidecarUrl)
  const withToken = host(tokenUrl, TOKEN)
  const headers = { 'accept-language': ACCEPT_LANGUAGE }
  const caught = error => `caught ${error.name}: ${error.message}`
  return {
    page: await live.page({ url: '/posts/1?from=runtime', headers, props: PAGE_PROPS }),
    missing: await live.page({ url: '/nothing/here', headers, props: PAGE_PROPS }),
    redirect: await live.page({ url: '/p/7', headers, props: PAGE_PROPS }),
    island: await live.island({ name: 'PostCard', props: ISLAND_PROPS, headers }),
    unknownIsland: await live
      .island({ name: 'Nope', props: ISLAND_PROPS, headers })
      .then(() => 'no error', caught),
    fallback: fallbackPageHtml({ url: '/down/posts/1', props: PAGE_PROPS }, OPTIONS),
    fallbackIsland: islandMarkup({ name: 'PostCard', props: ISLAND_PROPS, body: '' }),
    // The app of the sidecar has no route for /token/posts/1: the page has the status 404.
    tokenPage: await withToken.page({ url: '/token/posts/1', headers, props: PAGE_PROPS }),
    tokenIsland: await withToken.island({ name: 'PostCard', props: ISLAND_PROPS, headers }),
  }
}

/**
 * The tests of one framework on each runtime of `runtimes`. Each runtime has the `label` that
 * `GET /runtime` must give, and a `start(env)` that starts the app with the environment
 * `{ VENEER_URL, VENEER_DOWN_URL, VENEER_TOKEN_URL, VENEER_TOKEN }` and gives `{ url, stop }`. With `noNodeGlobals`, the tests
 * also check that the runtime has no Node global.
 */
export function runtimeSuite(framework, runtimes) {
  describe(framework, () => {
    const state = {}

    before(
      async () => {
        for (const file of ['ssr/dist/cli.js', 'ssr/dist/ember.js', 'ssr/dist/fetch.js'])
          assert.ok(existsSync(join(root, 'packages', file)), `${file}: run pnpm build first`)
        state.sidecar = await startProcess(process.execPath, [
          join(ssr, 'dist/cli.js'),
          join(ssr, 'tests/host/sidecar.mjs'),
          '--port',
          '0',
        ])
        state.recorder = await startRecorder(state.sidecar.url)
        state.downUrl = await closedUrl()
        state.tokenSidecar = await startProcess(
          process.execPath,
          [join(ssr, 'dist/cli.js'), join(ssr, 'tests/host/sidecar.mjs'), '--port', '0'],
          { VENEER_SIDECAR_TOKEN: TOKEN },
        )
        state.expected = await expectations(state.sidecar.url, state.tokenSidecar.url)
      },
      { timeout: 120_000 },
    )

    after(async () => {
      await state.recorder?.stop()
      await state.sidecar?.stop()
      await state.tokenSidecar?.stop()
    })

    it('gets the answers of a Node host from the veneer-sidecar CLI', () => {
      const { page, missing, redirect, island, unknownIsland, fallback } = state.expected
      assert.equal(page.status, 200)
      assert.match(page.html, /<title>From the runtime<\/title>/)
      assert.match(page.html, new RegExp(`<p class="lang">${ACCEPT_LANGUAGE}</p>`))
      assert.equal(missing.status, 404)
      assert.deepEqual(
        { redirect: redirect.redirect, status: redirect.status, location: redirect.location },
        { redirect: true, status: 302, location: '/posts/7' },
      )
      assert.match(island, /<h2>Card &amp; co<\/h2>/)
      assert.equal(unknownIsland, 'caught RenderRefusedError: no island Nope')
      assert.match(fallback, /<body><script type="application\/json" id="veneer-state">/)
      assert.equal(state.expected.tokenPage.status, 404)
      assert.equal(state.expected.tokenIsland, island)
    })

    for (const [name, runtime] of Object.entries(runtimes)) {
      describe(`${framework} on ${name}`, () => {
        let app

        const request = async path => {
          const response = await globalThis.fetch(new URL(path, app.url), {
            headers: REQUEST_HEADERS,
            redirect: 'manual',
          })
          return { status: response.status, headers: response.headers, body: await response.text() }
        }

        before(
          async () => {
            app = await runtime.start({
              VENEER_URL: state.recorder.url,
              VENEER_DOWN_URL: state.downUrl,
              VENEER_TOKEN_URL: state.tokenSidecar.url,
              VENEER_TOKEN: TOKEN,
            })
          },
          { timeout: 120_000 },
        )

        after(async () => {
          await app?.stop()
        })

        it(`runs in ${runtime.label}`, async () => {
          assert.equal((await request('/runtime')).body, runtime.label)
        })

        if (runtime.noNodeGlobals)
          it('has no Node global (Buffer, require, setImmediate)', async () => {
            assert.deepEqual(JSON.parse((await request('/globals')).body), {
              Buffer: 'undefined',
              require: 'undefined',
              setImmediate: 'undefined',
            })
          })

        it('renders a page with the bytes of a Node host', async () => {
          const response = await request('/posts/1?from=runtime')
          assert.equal(response.status, 200)
          assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8')
          assert.equal(response.body, state.expected.page.html)
        })

        it('sends the path, the query, the props and the accept-language header only', async () => {
          state.recorder.records.length = 0
          await request('/posts/1?from=runtime')
          assert.deepEqual(state.recorder.records, [
            {
              path: '/render',
              body: {
                url: '/posts/1?from=runtime',
                headers: { 'accept-language': ACCEPT_LANGUAGE },
                props: PAGE_PROPS,
              },
            },
          ])
        })

        it('answers with the status that a route of the app sets', async () => {
          const response = await request('/nothing/here')
          assert.equal(response.status, 404)
          assert.equal(response.body, state.expected.missing.html)
        })

        it('redirects with the status and the location of the app', async () => {
          const response = await request('/p/7')
          assert.equal(response.status, 302)
          assert.equal(response.headers.get('location'), '/posts/7')
          assert.equal(response.body, '')
        })

        it('writes an island with the bytes of a Node host', async () => {
          state.recorder.records.length = 0
          const response = await request('/islands/PostCard')
          assert.equal(response.status, 200)
          assert.equal(response.body, `<section>${state.expected.island}</section>`)
          assert.deepEqual(state.recorder.records, [
            {
              path: '/island',
              body: {
                name: 'PostCard',
                props: ISLAND_PROPS,
                headers: { 'accept-language': ACCEPT_LANGUAGE },
              },
            },
          ])
        })

        it('gives a 4xx of the sidecar to the error path', async () => {
          const response = await request('/islands/Nope')
          assert.equal(response.status, 500)
          assert.equal(response.body, state.expected.unknownIsland)
        })

        it('renders a page and an island with the token of a sidecar that needs it', async () => {
          const page = await request('/token/posts/1')
          assert.equal(page.status, 404)
          assert.equal(page.body, state.expected.tokenPage.html)
          const island = await request('/token/islands/PostCard')
          assert.equal(island.status, 200)
          assert.equal(island.body, `<section>${state.expected.tokenIsland}</section>`)
        })

        it('gives the 401 of no token and of a bad token to the error path', async () => {
          for (const [prefix, cause] of [
            ['/token-none', 'the client has no token'],
            ['/token-wrong', 'the token of the client is incorrect'],
          ]) {
            for (const path of ['/posts/1', '/islands/PostCard']) {
              const response = await request(`${prefix}${path}`)
              assert.equal(response.status, 500, `${prefix}${path}`)
              assert.equal(
                response.body,
                `caught RenderRefusedError: the sidecar answered 401: ${cause}. ` +
                  'Give the client the token of the sidecar.',
              )
              assert.ok(!response.body.includes(TOKEN) && !response.body.includes(WRONG_TOKEN))
            }
          }
        })

        it('falls back when the sidecar does not run, and logs a warning', async () => {
          const seen = JSON.parse((await request('/warnings')).body).length
          const page = await request('/down/posts/1')
          assert.equal(page.status, 200)
          assert.equal(page.body, state.expected.fallback)
          const island = await request('/down/islands/PostCard')
          assert.equal(island.status, 200)
          assert.equal(island.body, `<section>${state.expected.fallbackIsland}</section>`)
          const warnings = JSON.parse((await request('/warnings')).body).slice(seen)
          assert.equal(warnings.length, 2, JSON.stringify(warnings))
          assert.match(
            warnings[0],
            /^veneer: the renderer is not available \(.+\)\. The page \/down\/posts\/1 renders in the browser only\.$/,
          )
          assert.match(
            warnings[1],
            /^veneer: the renderer is not available \(.+\)\. The island PostCard renders in the browser only\.$/,
          )
        })
      })
    }
  })
}
