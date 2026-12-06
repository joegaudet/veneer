#!/usr/bin/env node
// veneer-sidecar <module> [--port 4300] [--host 127.0.0.1]
//
// Starts the render sidecar for the `render` export of <module>: a Vite SSR bundle of the app,
// or a module that Node runs as it is. The bare Ember names resolve to ember-source, so a module
// with no bundle also runs. An optional `renderIsland` export serves `POST /island`.
import { register } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import type { HookData } from './hooks.js'
import { createSidecar, type Render, type RenderIsland } from './index.js'

const usage = 'usage: veneer-sidecar <module> [--port 4300] [--host 127.0.0.1]'
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    port: { type: 'string', default: process.env['VENEER_PORT'] ?? '4300' },
    host: { type: 'string', default: process.env['VENEER_HOST'] ?? '127.0.0.1' },
    help: { type: 'boolean', default: false },
  },
})

if (values.help || positionals.length !== 1) {
  console.log(usage)
  process.exit(values.help ? 0 : 2)
}

const entry = pathToFileURL(resolve(positionals[0]!)).href
// ember-source resolves from the module, when the importer of an Ember name cannot find it.
const data: HookData = { base: entry }
register(new URL('./hooks.js', import.meta.url), { data })
const module = (await import(entry)) as { render?: unknown; renderIsland?: unknown }
if (typeof module.render !== 'function') {
  console.error(`veneer-sidecar: ${positionals[0]} has no "render" export`)
  process.exit(2)
}
if (module.renderIsland !== undefined && typeof module.renderIsland !== 'function') {
  console.error(`veneer-sidecar: the "renderIsland" export of ${positionals[0]} is not a function`)
  process.exit(2)
}

const server = createSidecar(
  module.renderIsland
    ? { render: module.render as Render, renderIsland: module.renderIsland as RenderIsland }
    : { render: module.render as Render },
)
server.listen(Number(values.port), values.host, () => {
  // With --port 0 the system gives a free port: log the port that the server got.
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : values.port
  console.log(`veneer-sidecar: listening on http://${values.host}:${port}`)
})
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => server.close(() => process.exit(0)))
