#!/usr/bin/env node
// veneer-routes <generate|check> [--router <file>] [--out <file>]
//
// Writes the route types of an Ember app from its router file, and checks them in CI.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, relative, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { generateRouteTypes } from './codegen.js'
import { parseRouter, RouterSyntaxError, type RouterMap } from './parse.js'

const usage = `usage: veneer-routes <generate|check> [--router <file>] [--out <file>]

  generate   Write the route types of the router file to the output file.
  check      Exit 1 if the output file is not the same as the route types of the router file.
             Use it in CI. It does not write a file.
  --router   The router file. Default: app/router.ts, else app/router.js.
  --out      The output file. Default: types/veneer-routes.d.ts.`

function stop(message: string): never {
  console.error(`veneer-routes: ${message}`)
  console.error(usage)
  process.exit(2)
}

function parse() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        router: { type: 'string' },
        out: { type: 'string', default: 'types/veneer-routes.d.ts' },
        help: { type: 'boolean', short: 'h', default: false },
      },
    })
  } catch (error) {
    return stop(error instanceof Error ? error.message : String(error))
  }
}

const { values, positionals } = parse()
if (values.help) {
  console.log(usage)
  process.exit(0)
}
const [command, ...extra] = positionals
if (command !== 'generate' && command !== 'check') stop(`unknown command "${command ?? ''}"`)
if (extra.length > 0) stop(`unknown argument "${extra[0]}"`)

function routerFile(): string {
  if (values.router !== undefined) {
    if (!existsSync(values.router)) stop(`${values.router} does not exist`)
    return values.router
  }
  const found = ['app/router.ts', 'app/router.js'].find(file => existsSync(file))
  return (
    found ?? stop('there is no app/router.ts or app/router.js. Give the router file with --router.')
  )
}

const router = routerFile()
const out = values.out
const slashes = (path: string) => path.split(sep).join('/')
const fromOut = slashes(relative(dirname(out), router))
const source = fromOut.startsWith('.') ? fromOut : `./${fromOut}`

let map: RouterMap
try {
  map = parseRouter(readFileSync(router, 'utf8'), { filename: router })
} catch (error) {
  if (!(error instanceof RouterSyntaxError)) throw error
  console.error(`${slashes(router)}:${error.line}:${error.column}: ${error.message}`)
  process.exit(1)
}
for (const warning of map.warnings) {
  console.error(`${slashes(router)}:${warning.line}:${warning.column}: warning: ${warning.message}`)
}

const types = generateRouteTypes(map, { source })
const current = existsSync(out) ? readFileSync(out, 'utf8') : undefined
const shown = slashes(out)
if (current === types) {
  console.log(`veneer-routes: ${shown} is up to date`)
} else if (command === 'check') {
  const problem = current === undefined ? 'does not exist' : 'is out of date'
  console.error(`veneer-routes: ${shown} ${problem}. Run "veneer-routes generate".`)
  process.exitCode = 1
} else {
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, types)
  const count = map.routes.filter(
    route => route.kind !== 'loading' && route.kind !== 'error',
  ).length
  console.log(`veneer-routes: wrote ${shown} (${count} routes)`)
}
