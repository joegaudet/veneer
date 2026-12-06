import { afterEach, describe, expect, it } from 'vitest'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// The CLI test runs the build (`pnpm build` runs before the unit tests in `pnpm gate`).
const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url))
const app = fileURLToPath(new URL('./fixtures/blog-app.mjs', import.meta.url))

let child: ChildProcess | undefined
afterEach(() => {
  child?.kill('SIGTERM')
  child = undefined
})

function startCli(args: string[]): Promise<string> {
  if (!existsSync(cli)) throw new Error(`${cli} is missing: run pnpm build first`)
  child = spawn(process.execPath, [cli, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
  return new Promise((resolve, reject) => {
    let out = ''
    child!.stdout!.on('data', (chunk: Buffer) => {
      out += chunk.toString()
      const match = /listening on (http:\/\/\S+)/.exec(out)
      if (match) resolve(match[1]!)
    })
    child!.stderr!.on('data', (chunk: Buffer) => (out += chunk.toString()))
    child!.on('exit', code => reject(new Error(`exit ${code}: ${out}`)))
  })
}

describe('veneer-sidecar', () => {
  it('serves the render export of a module, with Ember from ember-source', async () => {
    const base = await startCli([app, '--port', '0'])
    const port = Number(new URL(base).port)
    expect(port).toBeGreaterThan(0)
    const response = await fetch(`${base}/render`, {
      method: 'POST',
      body: JSON.stringify({
        url: '/posts/3',
        props: { post: { title: 'From Rails', tags: ['a', 'b'] } },
      }),
    })
    const result = await response.json()
    expect(result.status).toBe(200)
    expect(result.body).toBe(
      '<main><article><h1>From Rails</h1><ul class="tags"><li>a</li><li>b</li></ul></article></main>',
    )
  }, 20_000)

  it('answers 500 when a route template throws, and keeps running', async () => {
    const base = await startCli([app, '--port', '0'])
    const broken = await fetch(`${base}/render`, {
      method: 'POST',
      body: JSON.stringify({ url: '/broken' }),
    })
    expect(broken.status).toBe(500)
    expect(await broken.json()).toEqual({ error: 'the render failed' })
    const next = await fetch(`${base}/render`, {
      method: 'POST',
      body: JSON.stringify({
        url: '/posts/3',
        props: { post: { title: 'Still up', tags: ['a'] } },
      }),
    })
    expect(next.status).toBe(200)
    expect((await next.json()).body).toBe(
      '<main><article><h1>Still up</h1><ul class="tags"><li>a</li></ul></article></main>',
    )
  }, 20_000)

  it('serves the renderIsland export of a module at /island', async () => {
    const base = await startCli([app, '--port', '0'])
    const response = await fetch(`${base}/island`, {
      method: 'POST',
      body: JSON.stringify({
        name: 'PostCard',
        props: { post: { title: 'From <Rails>', tags: ['a', 'b'] } },
      }),
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      status: 200,
      html:
        '<div data-veneer-island="PostCard">' +
        '<script type="application/json" data-veneer-props>' +
        '{"post":{"title":"From \\u003cRails\\u003e","tags":["a","b"]}}</script>' +
        '<div data-veneer-root><article class="post-card"><h2>From &lt;Rails&gt;</h2>' +
        '<ul class="tags"><li>a</li><li>b</li></ul></article></div></div>',
    })
    const unknown = await fetch(`${base}/island`, {
      method: 'POST',
      body: JSON.stringify({ name: 'Nope', props: {} }),
    })
    expect(unknown.status).toBe(404)
    expect(await unknown.json()).toEqual({ error: 'no island Nope' })
  }, 20_000)

  it('answers 404 at /island when the module has no renderIsland export', async () => {
    const base = await startCli([
      fileURLToPath(new URL('./fixtures/render-only.mjs', import.meta.url)),
      '--port',
      '0',
    ])
    const response = await fetch(`${base}/island`, {
      method: 'POST',
      body: JSON.stringify({ name: 'PostCard', props: {} }),
    })
    expect(response.status).toBe(404)
  }, 20_000)

  it('stops with a message when the module has no render export', async () => {
    await expect(
      startCli([fileURLToPath(new URL('./fixtures/no-render.mjs', import.meta.url))]),
    ).rejects.toThrow(/has no "render" export/)
  }, 20_000)
})
