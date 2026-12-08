#!/usr/bin/env node
// veneer <adopt|eject> [path] [--features <list>] [--no-tests] [--dry-run]
// veneer manifest <module> --out <file>
//
// `adopt` moves an Ember app to Veneer and writes a test for each file that it changes. `eject`
// moves the app back to stock Ember. `manifest` writes the manifest of the server functions of
// a Node host.
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import {
  DEFAULT_FEATURES,
  FEATURES,
  planAdopt,
  planDiff,
  planEject,
  UsageError,
  writePlan,
  type Feature,
  type Plan,
} from './app.js'
import { writeFunctionManifest } from './manifest.js'
import { TEST_SCRIPT } from './written-tests.js'

const usage = `usage: veneer adopt [path] [--features <list>] [--no-tests] [--dry-run]
       veneer eject [path] [--dry-run]
       veneer manifest <module> --out <file>

  adopt         Move the Ember app in path (default: the current folder) to Veneer. For each
                file that changes, write a test in tests/veneer/ that shows that the change is
                safe. Run the tests with: npm run test:veneer
  eject         Move the app back to stock Ember. Remove the tests that adopt wrote.
  manifest      Write the manifest of the server functions of a Node host: each export of
                the module that serverFunction of @veneer-ts/ssr made. The JSON Schema comes
                from ~standard.jsonSchema of each schema (Zod 4.2+, Valibot, ArkType).

  --features    adopt: the parts of Veneer, with commas (default: ${DEFAULT_FEATURES.join(',')}):
                  literals      (array a b) becomes [a, b], (hash k=v) becomes { k: v }
                  strings       (concat "a" b) becomes \`a\${b}\`
                  vite          add veneerLiterals() to the plugins of the Vite config
                  service       add @veneer-ts/ember (the veneer service)
                  ember-source  use the Veneer build of ember-source (never a default)
  --no-tests    adopt: write no tests.
  --dry-run     Show a diff of each change. Write no file.
  --out         manifest: the file of the manifest, for example server-functions.json.

Veneer is not released. The @veneer-ts packages are not on npm yet.`

function stop(message: string): never {
  console.error(`veneer: ${message}`)
  console.error(usage)
  process.exit(2)
}

function parse() {
  try {
    return parseArgs({
      allowPositionals: true,
      allowNegative: true,
      options: {
        features: { type: 'string' },
        tests: { type: 'boolean', default: true },
        'dry-run': { type: 'boolean', default: false },
        out: { type: 'string' },
        help: { type: 'boolean', short: 'h', default: false },
      },
    })
  } catch (error) {
    return stop(error instanceof Error ? error.message : String(error))
  }
}

function features(list: string | undefined): Feature[] | undefined {
  if (list === undefined) return undefined
  const names = list
    .split(',')
    .map(name => name.trim())
    .filter(name => name !== '')
  const unknown = names.filter(name => !(FEATURES as readonly string[]).includes(name))
  if (unknown.length > 0)
    stop(`unknown feature "${unknown.join('", "')}". The features are ${FEATURES.join(', ')}.`)
  if (names.length === 0) stop('give one or more features')
  return FEATURES.filter(feature => names.includes(feature))
}

function report(plan: Plan, dryRun: boolean): void {
  const files = plan.changes.filter(change => !change.path.startsWith('tests/veneer/'))
  const tests = plan.changes.filter(change => change.path.startsWith('tests/veneer/'))
  const verb = dryRun ? 'would change' : 'changed'
  if (!plan.ok && !dryRun) {
    console.log(`veneer ${plan.command}: changed no file, because of the errors below.`)
  } else if (plan.command === 'adopt') {
    console.log(
      `veneer adopt: ${verb} ${files.length} ${files.length === 1 ? 'file' : 'files'}, and ${dryRun ? 'would write' : 'wrote'} ${tests.length} ${tests.length === 1 ? 'test' : 'tests'}.`,
    )
  } else {
    console.log(
      `veneer eject: ${verb} ${files.length} ${files.length === 1 ? 'file' : 'files'}, and ${dryRun ? 'would remove' : 'removed'} ${tests.length} ${tests.length === 1 ? 'test' : 'tests'}.`,
    )
  }
  for (const message of plan.messages) {
    const prefix = message.level === 'info' ? '  ' : `  ${message.level}: `
    ;(message.level === 'info' ? console.log : console.error)(`${prefix}${message.text}`)
  }
  if (!plan.ok) {
    console.error(
      plan.command === 'adopt'
        ? 'Fix the errors, or give --features with only the features that can change the app (veneer --help shows them).'
        : 'Fix the errors, then run veneer eject again.',
    )
  }
  if (dryRun || !plan.ok || plan.changes.length === 0) return
  console.log('')
  console.log('Next steps:')
  if (plan.command === 'adopt') {
    console.log('  1. Install the dependencies (npm install, pnpm install or yarn).')
    if (tests.length > 0)
      console.log(
        `  2. Run the tests that veneer adopt wrote: npm run test:veneer (${TEST_SCRIPT}).`,
      )
    console.log(`  ${tests.length > 0 ? 3 : 2}. Build the app and run its tests.`)
  } else {
    console.log('  1. Install the dependencies (npm install, pnpm install or yarn).')
    console.log('  2. Build the app and run its tests.')
  }
  console.log('Veneer is not released. The @veneer-ts packages are not on npm yet.')
}

const { values, positionals } = parse()
if (values.help) {
  console.log(usage)
  process.exit(0)
}
async function manifest(): Promise<never> {
  const [, modulePath, ...more] = positionals
  if (modulePath === undefined || more.length > 0) stop('manifest needs one module')
  if (values.out === undefined) stop('manifest needs --out <file>')
  try {
    const names = await writeFunctionManifest(modulePath, values.out)
    console.log(
      `veneer manifest: wrote ${names.length} ${names.length === 1 ? 'function' : 'functions'} to ${values.out}: ${names.join(', ')}`,
    )
    process.exit(0)
  } catch (error) {
    console.error(`veneer manifest: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }
}

const [command, path = '.', ...rest] = positionals
if (command === 'manifest') await manifest()
if (command !== 'adopt' && command !== 'eject') stop(`unknown command "${command ?? ''}"`)
if (values.out !== undefined) stop('only manifest has --out')
if (rest.length > 0) stop(`one path only, not "${rest.join(' ')}"`)
if (command === 'eject' && (values.features !== undefined || !values.tests)) {
  stop('eject has no --features and no --no-tests')
}

let plan: Plan
try {
  const root = resolve(path)
  plan =
    command === 'adopt'
      ? planAdopt({ root, features: features(values.features), tests: values.tests })
      : planEject({ root })
} catch (error) {
  if (error instanceof UsageError) stop(error.message)
  throw error
}
const dryRun = values['dry-run']
// A plan with an error writes no file: a part of a move to Veneer is not safe to keep.
if (dryRun) process.stdout.write(planDiff(plan))
else if (plan.ok) writePlan(plan)
report(plan, dryRun)
process.exit(plan.ok ? 0 : 1)
