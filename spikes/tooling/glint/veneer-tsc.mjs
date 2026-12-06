#!/usr/bin/env node
// A prototype of the `veneer-tsc` bin of `@veneer-ts/glint`: `ember-tsc` with the Veneer rewrite.
// It installs the wrapper on the copy of @glint/ember-tsc that the project resolves, then runs the
// same `run()` as node_modules/@glint/ember-tsc/bin/ember-tsc.js. ember-tsc finds the Glint
// config from the current folder (`findConfig(cwd)` in lib/cli/run-volar-tsc.js), so run it in
// the folder of the tsconfig.json.
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { installFrom } from './veneer-glint.mjs'

const from = join(process.cwd(), 'package.json')
await installFrom(from)
const base = createRequire(from).resolve('@glint/ember-tsc/package.json').replace(/package\.json$/, '')
const { run } = await import(`${base}lib/cli/run-volar-tsc.js`)
run()
