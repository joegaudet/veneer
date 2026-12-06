// `veneer adopt` and `veneer eject`. Each command makes a plan: the new text of each file, and
// the messages. `writePlan` writes it; `planDiff` shows it as a unified diff (`--dry-run`).
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { LiteralError, transformModule, type LiteralKind } from '@veneer-ts/compiler'
import { applyChanges, type Change } from './changes.js'
import { unifiedDiff } from './diff.js'
import { keysAt, removeProperty, setProperty } from './json.js'
import { rewriteModule } from './module.js'
import type { Helper, Kind } from './template.js'
import { atLeast, lowerBound, parseVersion, veneerAlias, veneerAliasVersion } from './version.js'
import {
  addVeneerLiterals,
  hasVeneerLiterals,
  removeVeneerLiterals,
  VITE_CONFIGS,
  ViteConfigError,
} from './vite.js'
import {
  isWrittenTest,
  packageJsonTest,
  parseWrittenTest,
  templateTest,
  TEST_SCRIPT,
  TESTS_FOLDER,
  testPath,
  viteTest,
  type WrittenTest,
} from './written-tests.js'

/** A part of the move to Veneer. */
export type Feature = 'literals' | 'strings' | 'vite' | 'service' | 'ember-source'

export const FEATURES: readonly Feature[] = [
  'literals',
  'strings',
  'vite',
  'service',
  'ember-source',
]

/** The features of `veneer adopt` with no `--features`. `ember-source` is never a default. */
export const DEFAULT_FEATURES: readonly Feature[] = ['literals', 'strings', 'vite', 'service']

/** The packages that `veneer adopt` adds to devDependencies. */
export const COMPILER_PACKAGE = '@veneer-ts/compiler'
export const EMBER_PACKAGE = '@veneer-ts/ember'

export interface FileChange {
  /** The path from the root of the app, with "/". */
  path: string
  /** `null` for a new file. */
  before: string | null
  /** `null` for a file that goes. */
  after: string | null
}

export interface Message {
  level: 'info' | 'warning' | 'error'
  text: string
}

export interface Plan {
  command: 'adopt' | 'eject'
  root: string
  changes: FileChange[]
  messages: Message[]
  /** `false` when a part of the command failed. The other parts are in the plan. */
  ok: boolean
}

/** A command line or an app that the codemod cannot use. */
export class UsageError extends Error {
  override name = 'UsageError'
}

export interface AdoptOptions {
  /** The folder of the app: it has the package.json of the app. */
  root: string
  features?: readonly Feature[]
  /** Writes a test for each file that changes. The default is `true`. */
  tests?: boolean
}

/** The version of the Veneer packages: the version of this package (the versions are fixed). */
function veneerVersion(): string {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
    version: string
  }
  return pkg.version
}

class PlanBuilder implements Plan {
  readonly changes: FileChange[] = []
  readonly messages: Message[] = []
  ok = true
  readonly command: 'adopt' | 'eject'
  readonly root: string

  constructor(command: 'adopt' | 'eject', root: string) {
    this.command = command
    this.root = root
  }

  info(text: string): void {
    this.messages.push({ level: 'info', text })
  }

  warn(text: string): void {
    this.messages.push({ level: 'warning', text })
  }

  error(text: string): void {
    this.messages.push({ level: 'error', text })
    this.ok = false
  }

  change(path: string, before: string | null, after: string | null): void {
    if (before !== after) this.changes.push({ path, before, after })
  }

  has(path: string): boolean {
    return this.changes.some(change => change.path === path)
  }
}

function read(root: string, path: string): string | null {
  const file = join(root, path)
  return existsSync(file) ? readFileSync(file, 'utf8') : null
}

function readPackageJson(root: string): string {
  const text = read(root, 'package.json')
  if (text === null)
    throw new UsageError(`${root} has no package.json. Give the folder of the app.`)
  try {
    JSON.parse(text)
  } catch (error) {
    throw new UsageError(`package.json is not JSON: ${String(error)}`)
  }
  return text
}

interface PackageJson {
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  scripts?: Record<string, string>
}

const parsePackage = (text: string) => JSON.parse(text) as PackageJson

const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies'] as const

function emberSource(
  text: string,
): { field: (typeof DEPENDENCY_FIELDS)[number]; range: string } | null {
  const pkg = parsePackage(text)
  for (const field of DEPENDENCY_FIELDS) {
    const range = pkg[field]?.['ember-source']
    if (typeof range === 'string') return { field, range }
  }
  return null
}

function installedEmberVersion(root: string): string | null {
  const text = read(root, 'node_modules/ember-source/package.json')
  if (text === null) return null
  const version = (JSON.parse(text) as { version?: unknown }).version
  return typeof version === 'string' ? version : null
}

const SKIPPED_FOLDERS = new Set(['node_modules', 'dist', 'tmp', 'declarations'])

/** The .hbs, .gjs and .gts files of the app, from the root, with "/", in order. */
function templateFiles(root: string): string[] {
  const files: string[] = []
  const walk = (folder: string) => {
    const entries = readdirSync(folder, { withFileTypes: true })
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    for (const entry of entries) {
      const path = join(folder, entry.name)
      if (entry.isDirectory()) {
        if (!SKIPPED_FOLDERS.has(entry.name) && !entry.name.startsWith('.')) walk(path)
      } else if (entry.isFile() && /\.(hbs|gjs|gts)$/.test(entry.name)) {
        files.push(relative(root, path).split(sep).join('/'))
      }
    }
  }
  walk(root)
  return files
}

/** The tests that `veneer adopt` wrote, by path. */
function writtenTests(root: string): Map<string, string> {
  const found = new Map<string, string>()
  const folder = join(root, TESTS_FOLDER)
  if (!existsSync(folder)) return found
  const walk = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (entry.isFile()) {
        const text = readFileSync(path, 'utf8')
        if (isWrittenTest(text)) found.set(relative(root, path).split(sep).join('/'), text)
      }
    }
  }
  walk(folder)
  return found
}

function findViteConfig(root: string): string | null {
  return VITE_CONFIGS.find(name => existsSync(join(root, name))) ?? null
}

/** Makes the plan of `veneer adopt`. Throws a `UsageError` when the folder has no package.json. */
export function planAdopt(options: AdoptOptions): Plan {
  const root = options.root
  const features = new Set(options.features ?? DEFAULT_FEATURES)
  const writeTests = options.tests ?? true
  const plan = new PlanBuilder('adopt', root)
  const pkgText = readPackageJson(root)
  const existingTests = writtenTests(root)
  const tests = new Map<string, string>()
  const addTest = (file: string, text: string): boolean => {
    const path = testPath(file)
    const existing = read(root, path)
    if (existing !== null && !isWrittenTest(existing)) {
      plan.error(`${path} is there, and veneer adopt did not write it. ${file} does not change.`)
      return false
    }
    tests.set(path, text)
    return true
  }

  // ember-source: the version decides if the imports of array and hash can go.
  const ember = emberSource(pkgText)
  let emberRange = ember?.range ?? null
  let alias: { field: string; before: string; after: string } | null = null
  if (features.has('ember-source')) {
    if (!ember) {
      plan.error('ember-source: package.json has no ember-source dependency.')
    } else if (veneerAliasVersion(ember.range)) {
      plan.info(`ember-source: ${ember.range} is the Veneer build already.`)
    } else {
      const installed = installedEmberVersion(root)
      const version = installed ?? lowerBound(ember.range)?.text ?? null
      const parsed = version === null ? null : parseVersion(version)
      if (!parsed) {
        plan.error(
          `ember-source: the codemod cannot read a version from "${ember.range}". Install the dependencies, then run veneer adopt again.`,
        )
      } else if (!atLeast(parsed, 7, 4, 2)) {
        // ember-source/README.md: the Veneer patches apply to 7.4.2 and later.
        plan.error(
          `ember-source: Veneer has no build of ember-source ${parsed.text}. The Veneer patches apply to 7.4.2 and later.`,
        )
      } else {
        alias = { field: ember.field, before: ember.range, after: veneerAlias(parsed.text) }
        emberRange = alias.after
        if (!installed) {
          plan.info(
            `ember-source: the alias uses ${parsed.text}, the lowest version of "${ember.range}" (ember-source is not in node_modules).`,
          )
        }
      }
    }
  }
  const bound = emberRange === null ? null : lowerBound(emberRange)
  const installed = installedEmberVersion(root)
  const installedVersion = installed === null ? null : parseVersion(installed)
  const keywords =
    bound !== null &&
    atLeast(bound, 7, 1) &&
    (installedVersion === null || atLeast(installedVersion, 7, 1))

  // Vite: the Veneer compiler runs only as a Vite plugin.
  const viteFile = findViteConfig(root)
  const viteText = viteFile === null ? null : read(root, viteFile)
  let buildRunsPlugin = viteText !== null && hasVeneerLiterals(viteText)
  let compilerNeeded = false
  if (features.has('vite')) {
    if (viteFile === null || viteText === null) {
      plan.error(
        `vite: the app has no ${VITE_CONFIGS.join(', ')}. The Veneer compiler runs only as a Vite plugin: move the app to Vite (Embroider) first.`,
      )
    } else {
      try {
        const after = addVeneerLiterals(viteText, viteFile)
        if (after === viteText || !writeTests || addTest(viteFile, viteTest({ file: viteFile }))) {
          compilerNeeded = true
          buildRunsPlugin = true
          if (after !== viteText) {
            plan.change(viteFile, viteText, after)
            plan.info(`vite: added veneerLiterals() to ${viteFile}.`)
          }
        }
      } catch (error) {
        if (!(error instanceof ViteConfigError)) throw error
        plan.error(`vite: ${error.message}`)
        buildRunsPlugin = false
      }
    }
  }

  // The templates.
  const helpers = new Set<Kind>([
    ...(features.has('literals') ? (['array', 'hash'] as const) : []),
    ...(features.has('strings') ? (['concat'] as const) : []),
  ])
  if (helpers.size > 0) {
    const names = ['literals', 'strings']
      .filter(name => features.has(name as Feature))
      .join(' and ')
    if (!buildRunsPlugin) {
      plan.error(
        `${names}: the templates do not change, because the build of the app does not run veneerLiterals(). Add it to the Vite config (veneer adopt --features vite), then run veneer adopt again.`,
      )
    } else {
      compilerNeeded = true
      rewriteTemplates(plan, root, {
        helpers,
        removeImports: keywords,
        addTest: writeTests ? addTest : null,
      })
      if (
        !keywords &&
        features.has('literals') &&
        plan.changes.some(change => /\.g[jt]s$/.test(change.path))
      ) {
        plan.info(
          `literals: the imports of array and hash from '@ember/helper' stay. ${bound ? `ember-source ${bound.text}` : 'This ember-source'} does not have them as keywords: they are keywords from ember-source 7.1.`,
        )
      }
    }
  }

  // package.json.
  const version = `^${veneerVersion()}`
  let pkgAfter = pkgText
  const addDevDependency = (name: string) => {
    const pkg = parsePackage(pkgAfter)
    if (pkg.dependencies?.[name] !== undefined || pkg.devDependencies?.[name] !== undefined) return
    pkgAfter = setProperty(pkgAfter, ['devDependencies'], name, version, { after: 'dependencies' })
  }
  if (compilerNeeded) addDevDependency(COMPILER_PACKAGE)
  if (features.has('service')) addDevDependency(EMBER_PACKAGE)
  if (alias) pkgAfter = setProperty(pkgAfter, [alias.field], 'ember-source', alias.after)
  const changesTests = writeTests && (tests.size > 0 || pkgAfter !== pkgText)
  if (changesTests) {
    const script = parsePackage(pkgAfter).scripts?.['test:veneer']
    if (script === undefined) {
      pkgAfter = setProperty(pkgAfter, ['scripts'], 'test:veneer', TEST_SCRIPT)
    } else if (script !== TEST_SCRIPT) {
      plan.warn(
        `package.json has a test:veneer script that is not "${TEST_SCRIPT}". The script does not change.`,
      )
    }
  }
  if (pkgAfter !== pkgText) {
    plan.change('package.json', pkgText, pkgAfter)
    if (writeTests) {
      const final = parsePackage(pkgAfter)
      const aliasNow = emberSource(pkgAfter)
      const before =
        alias?.before ??
        parseWrittenTest(existingTests.get(testPath('package.json')) ?? '')?.emberSourceBefore
      addTest(
        'package.json',
        packageJsonTest({
          devDependencies: [COMPILER_PACKAGE, EMBER_PACKAGE].filter(
            name => final.devDependencies?.[name] !== undefined,
          ),
          ...(aliasNow && veneerAliasVersion(aliasNow.range) && before !== undefined
            ? { emberSource: { field: aliasNow.field, before } }
            : {}),
          script: final.scripts?.['test:veneer'] === TEST_SCRIPT,
        }),
      )
    }
    const added = [COMPILER_PACKAGE, EMBER_PACKAGE].filter(
      name =>
        parsePackage(pkgText).devDependencies?.[name] === undefined &&
        parsePackage(pkgAfter).devDependencies?.[name] !== undefined,
    )
    if (added.length > 0)
      plan.info(`package.json: added ${added.join(' and ')} to devDependencies.`)
    if (alias) {
      plan.info(
        `ember-source: "${alias.before}" became "${alias.after}". @veneer-ts/ember-source is not on npm yet: the install fails until Veneer is released.`,
      )
    }
  }
  for (const [path, text] of tests) plan.change(path, read(root, path), text)
  return plan
}

interface TemplateOptions {
  helpers: ReadonlySet<Kind>
  removeImports: boolean
  /** Adds the test of a file, or null for no tests. Gives `false` when the test cannot go there. */
  addTest: ((file: string, text: string) => boolean) | null
}

function rewriteTemplates(plan: PlanBuilder, root: string, options: TemplateOptions): void {
  for (const file of templateFiles(root)) {
    const source = readFileSync(join(root, file), 'utf8')
    const result = rewriteModule(source, file, {
      helpers: options.helpers,
      removeImports: options.removeImports,
    })
    if (result.status === 'error') {
      plan.error(`${file}: ${result.message}`)
      continue
    }
    if (result.status === 'has-literals') {
      plan.info(
        `${file}: not changed. It has a Veneer ${SYNTAX[result.kind]} at line ${result.line}, column ${result.column} already.`,
      )
      continue
    }
    for (const skip of result.skipped) {
      plan.warn(`${file}:${skip.line}:${skip.column}: ${skip.call} stays: ${skip.reason}.`)
    }
    if (result.status === 'unchanged') continue
    const test = templateTest({ file, original: source, changes: result.changes })
    if (options.addTest && !options.addTest(file, test)) continue
    plan.change(file, source, result.code)
    const removed =
      result.removedImports.length > 0
        ? `, and removed the import of ${result.removedImports.join(' and ')}`
        : ''
    plan.info(
      `${file}: rewrote ${result.rewritten} ${result.rewritten === 1 ? 'call' : 'calls'}${removed}.`,
    )
  }
}

/** The name of each kind of Veneer syntax in a template. */
const SYNTAX: Readonly<Record<LiteralKind, string>> = {
  array: 'array literal',
  hash: 'hash literal',
  template: 'template string',
  private: 'private name (this.#name)',
}

/** What eject writes in place of a literal. */
const HELPER_CALLS = 'a helper call ((array), (hash) or (concat))'

export interface EjectOptions {
  root: string
}

/** Makes the plan of `veneer eject`. Throws a `UsageError` when the folder has no package.json. */
export function planEject(options: EjectOptions): Plan {
  const root = options.root
  const plan = new PlanBuilder('eject', root)
  const pkgText = readPackageJson(root)
  const tests = writtenTests(root)
  const records = new Map<string, WrittenTest>()
  for (const text of tests.values()) {
    const record = parseWrittenTest(text)
    if (record?.file !== undefined) records.set(record.file, record)
  }

  // ember-source after eject: the range from before veneer adopt, in place of the Veneer build.
  // ember-source 7.1 and later has array and hash as keywords in strict mode (CHANGELOG of
  // v7.1.0: https://github.com/emberjs/ember.js/blob/v7.4.2/CHANGELOG.md). An older version
  // needs the import of the helpers that eject writes.
  const ember = emberSource(pkgText)
  const aliasVersion = ember ? veneerAliasVersion(ember.range) : null
  const rangeAfter = aliasVersion
    ? (records.get('package.json')?.emberSourceBefore ?? aliasVersion)
    : (ember?.range ?? null)
  const bound = rangeAfter === null ? null : lowerBound(rangeAfter)
  const installed = aliasVersion ? null : installedEmberVersion(root)
  const installedVersion = installed === null ? null : parseVersion(installed)
  const keywords =
    bound !== null &&
    atLeast(bound, 7, 1) &&
    (installedVersion === null || atLeast(installedVersion, 7, 1))

  for (const file of templateFiles(root)) {
    const source = readFileSync(join(root, file), 'utf8')
    let build: string
    const kinds = new Set<LiteralKind>()
    try {
      const result = transformModule(source, file, { importHelpers: !keywords })
      if (!result.changed) continue
      build = result.code
      for (const literal of result.literals) kinds.add(literal.kind)
    } catch (error) {
      const message = error instanceof LiteralError ? error.message : String(error)
      plan.error(`${file}: the Veneer compiler stops at this file: ${message}`)
      continue
    }
    const record = records.get(file)
    const after = restore(build, record)
    plan.change(file, source, after)
    const literals = [...kinds].some(kind => kind !== 'private')
    if (record?.original === undefined) {
      if (literals) plan.info(`${file}: wrote ${HELPER_CALLS} in place of each literal.`)
    } else if (after === record.original) {
      plan.info(`${file}: gave back the text from before veneer adopt.`)
    } else {
      plan.info(
        `${file}: changed after veneer adopt. Eject wrote ${HELPER_CALLS} in place of each literal.`,
      )
      if (record.changes?.some(change => change.remove !== '')) {
        plan.info(
          `${file}: the import of array or hash from '@ember/helper' does not come back. ember-source 7.1 and later does not need it.`,
        )
      }
    }
    if (kinds.has('private')) {
      plan.info(
        `${file}: wrote an accessor function for each private name in a template (this.#name), and set it in a static block of the class.`,
      )
      if (file.endsWith('.gts')) {
        plan.warn(
          `${file}: the accessor of a private name has the type any. Glint does not check the value that the template reads.`,
        )
      }
    }
  }

  const viteFile = findViteConfig(root)
  const viteText = viteFile === null ? null : read(root, viteFile)
  if (viteFile !== null && viteText !== null) {
    try {
      const after = removeVeneerLiterals(viteText, viteFile)
      if (after !== viteText) {
        plan.change(viteFile, viteText, after)
        plan.info(`vite: removed veneerLiterals() from ${viteFile}.`)
      }
    } catch (error) {
      if (!(error instanceof ViteConfigError)) throw error
      plan.error(`vite: ${error.message}`)
    }
  }

  let pkgAfter = pkgText
  for (const field of DEPENDENCY_FIELDS) {
    for (const name of [COMPILER_PACKAGE, EMBER_PACKAGE]) {
      pkgAfter = removeProperty(pkgAfter, [field], name)
    }
  }
  const script = parsePackage(pkgAfter).scripts?.['test:veneer']
  if (script === TEST_SCRIPT) pkgAfter = removeProperty(pkgAfter, ['scripts'], 'test:veneer')
  else if (script !== undefined)
    plan.warn(
      'package.json: the test:veneer script is not the one that veneer adopt wrote. It stays.',
    )
  const emberNow = emberSource(pkgAfter)
  const aliasNow = emberNow ? veneerAliasVersion(emberNow.range) : null
  if (emberNow && aliasNow) {
    const before = records.get('package.json')?.emberSourceBefore
    pkgAfter = setProperty(pkgAfter, [emberNow.field], 'ember-source', before ?? aliasNow)
    if (before !== undefined) {
      plan.info(`ember-source: "${emberNow.range}" became "${before}" again.`)
    } else {
      plan.warn(
        `ember-source: the range from before veneer adopt is not known (${testPath('package.json')} is not there). ember-source is ${aliasNow} now: change the range if necessary.`,
      )
    }
  }
  // An object that eject made empty goes, as veneer adopt added it.
  for (const field of ['devDependencies', 'scripts']) {
    const keys = keysAt(pkgAfter, [field])
    if (keys?.length === 0 && (keysAt(pkgText, [field])?.length ?? 0) > 0) {
      pkgAfter = removeProperty(pkgAfter, [], field)
    }
  }
  if (pkgAfter !== pkgText) {
    plan.change('package.json', pkgText, pkgAfter)
    plan.info('package.json: removed the Veneer packages.')
  }

  for (const [path, text] of tests) plan.change(path, text, null)
  if (tests.size > 0)
    plan.info(`removed ${tests.size} ${tests.size === 1 ? 'test' : 'tests'} from ${TESTS_FOLDER}.`)
  return plan
}

/**
 * The text that eject writes for a template file: the file from before `veneer adopt` when its
 * Veneer build is still the build that the test of the file expects, else the Veneer build.
 */
function restore(build: string, record: WrittenTest | undefined): string {
  if (record?.original === undefined) return build
  try {
    if (build === applyChanges(record.original, record.changes ?? ([] as Change[])))
      return record.original
  } catch {
    return build
  }
  return build
}

/** Writes the plan to the app. A file that goes, goes with each folder that it leaves empty. */
export function writePlan(plan: Plan): void {
  const emptied = new Set<string>()
  for (const change of plan.changes) {
    const file = join(plan.root, change.path)
    if (change.after === null) {
      rmSync(file, { force: true })
      emptied.add(dirname(file))
    } else {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, change.after)
    }
  }
  const root = join(plan.root)
  for (const start of emptied) {
    for (
      let folder = start;
      folder.startsWith(root + sep) && folder !== root;
      folder = dirname(folder)
    ) {
      if (!existsSync(folder) || readdirSync(folder).length > 0) break
      rmdirSync(folder)
    }
  }
}

/** The unified diff of each change of the plan. */
export function planDiff(plan: Plan): string {
  return plan.changes.map(change => unifiedDiff(change.path, change.before, change.after)).join('')
}

export type { Helper }
