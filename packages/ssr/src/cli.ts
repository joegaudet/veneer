#!/usr/bin/env node
// veneer-sidecar <module> [--port 4300] [--host 127.0.0.1] [--token-file <path>] [--allow-no-token]
//
// Starts the render sidecar for the `render` export of <module>: a Vite SSR bundle of the app,
// or a module that Node runs as it is. The bare Ember names resolve to ember-source, so a module
// with no bundle also runs. An optional `renderIsland` export serves `POST /island`.
//
// The token comes from the file of --token-file, or else from the env var VENEER_SIDECAR_TOKEN.
// There is no --token option: the process list (`ps`) shows each argument to each user of the
// computer. The CLI removes VENEER_SIDECAR_TOKEN from process.env before it loads the module, so
// the code of the app and its child processes do not get the token from the env.
import { readFileSync } from 'node:fs'
import { register } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { checkToken, isLoopbackHost, TOKEN_ENV } from './auth.js'
import type { HookData } from './hooks.js'
import { createSidecar, type Render, type RenderIsland } from './index.js'

const usage =
  'usage: veneer-sidecar <module> [--port 4300] [--host 127.0.0.1] [--token-file <path>] [--allow-no-token]'

/** Writes the message and the usage to stderr, and stops with the code 2. */
function stop(message: string): never {
  console.error(`veneer-sidecar: ${message}`)
  console.error(usage)
  process.exit(2)
}

const args = process.argv.slice(2)
// Do not show the value of --token in the message: it is a secret.
if (args.some(arg => arg === '--token' || arg.startsWith('--token=')))
  stop(
    `there is no --token option, because the process list shows each argument. ` +
      `For the token, use --token-file <path> or the env var ${TOKEN_ENV}.`,
  )

let parsed
try {
  parsed = parseArgs({
    args,
    allowPositionals: true,
    options: {
      port: { type: 'string', default: process.env['VENEER_PORT'] ?? '4300' },
      host: { type: 'string', default: process.env['VENEER_HOST'] ?? '127.0.0.1' },
      'token-file': { type: 'string' },
      'allow-no-token': { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  })
} catch (error) {
  stop(error instanceof Error ? error.message : String(error))
}
const { values, positionals } = parsed

if (values.help || positionals.length !== 1) {
  console.log(usage)
  process.exit(values.help ? 0 : 2)
}

/** The token, if checkToken() accepts it. Else the CLI stops: the message does not show it. */
function check(token: string, source: string): string {
  try {
    checkToken(token)
  } catch (error) {
    stop(`${source}: ${error instanceof Error ? error.message : String(error)}`)
  }
  return token
}

/** The token of --token-file, or else of the env var. An empty env var gives no token. */
function readToken(file: string | undefined): string | undefined {
  if (file === undefined) {
    const token = process.env[TOKEN_ENV]
    return token ? check(token, TOKEN_ENV) : undefined
  }
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? String(error.code) : String(error)
    stop(`cannot read the token file ${file}: ${code}`)
  }
  // A file often ends with a line break.
  const token = text.trim()
  if (token === '') stop(`the token file ${file} is empty`)
  return check(token, `the token file ${file}`)
}

const token = readToken(values['token-file'])
delete process.env[TOKEN_ENV]

if (token === undefined && !isLoopbackHost(values.host)) {
  const risk =
    `the host ${values.host} is not a loopback address, and the sidecar has no token. ` +
    'Each computer that can connect to the sidecar can render with it.'
  if (!values['allow-no-token'])
    stop(
      `${risk} Give a token with --token-file <path> or the env var ${TOKEN_ENV}, ` +
        'or start with --allow-no-token (for example on a private network that you trust).',
    )
  console.error(`veneer-sidecar: ${risk}`)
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

const server = createSidecar({
  render: module.render as Render,
  ...(module.renderIsland ? { renderIsland: module.renderIsland as RenderIsland } : {}),
  ...(token === undefined ? {} : { token }),
})
server.listen(Number(values.port), values.host, () => {
  // With --port 0 the system gives a free port: log the port that the server got.
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : values.port
  console.log(`veneer-sidecar: listening on http://${values.host}:${port}`)
})
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => server.close(() => process.exit(0)))
