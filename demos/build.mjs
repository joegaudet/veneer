// `pnpm --filter veneer-demos build`: builds the demos into the Build Output API folder of Vercel,
// `.vercel/output` (https://vercel.com/docs/build-output-api). Vercel deploys that folder as it
// is, and `serve.mjs` runs the same files on the laptop and in the gate.
//
//   static/                 demo.css and the browser bundles (/ssr/assets/*.js)
//   functions/host.func     the Hono host (each other path)
//   functions/api/sidecar.func   the render sidecar (/api/render, /api/island, /api/health)
//
// Run it after `pnpm build`: the bundles use the build of the @veneer-ts packages.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const out = join(here, '.vercel', 'output')
const require = createRequire(join(root, 'package.json'))
// Vite comes with vitest, a dev dependency of the root.
const vite = createRequire(require.resolve('vitest/package.json'))('vite')
const { emberSourceCandidates } = await import(join(root, 'packages/ssr/src/ember-names.ts'))
const ssrPackage = join(root, 'packages/ssr/package.json')

/**
 * Resolves the bare Ember names (`@ember/*`) to ember-source, with the table of the Node hooks.
 * As the hooks do, a name that resolves normally (such as the packages of simple-dom) stays.
 */
const emberSource = ({ from } = {}) => ({
  name: 'veneer:ember-source',
  enforce: 'pre',
  async resolveId(source, importer) {
    // As Node does, simple-dom loads from its CommonJS `main`. Its `module` files are not
    // complete: the ES build of @simple-dom/document 1.4.0 has only a default export, so
    // `export { createDocument }` of simple-dom fails there.
    if (/^(simple-dom|@simple-dom\/[\w-]+)$/.test(source))
      return createRequire(importer ?? ssrPackage).resolve(source)
    if (await this.resolve(source, importer, { skipSelf: true })) return null
    for (const base of from ? [from] : [importer, ssrPackage])
      for (const candidate of emberSourceCandidates(source)) {
        const resolved = await this.resolve(candidate, base, { skipSelf: true })
        if (resolved) return resolved
      }
    return null
  },
})

/**
 * The browser bundles of one demo: one file for each entry, with no shared chunk. So each step
 * page loads one script, and the request log of a step shows only what that step needs.
 */
async function browser(demo, entries) {
  const outDir = join(out, 'static', demo.path, 'assets')
  for (const name of entries)
    await vite.build({
      configFile: false,
      logLevel: 'warn',
      root: here,
      plugins: [emberSource()],
      build: {
        outDir,
        emptyOutDir: false,
        minify: true,
        lib: {
          entry: join(here, demo.dir, `entry-${name}.mjs`),
          formats: ['es'],
          fileName: () => `${name}.js`,
        },
      },
    })
}

/**
 * One Node function: one ESM file with each dependency in it, and its .vc-config.json. With
 * `emberFrom`, the Ember names resolve from that folder (the patched ember-source).
 */
async function func(name, entry, { emberFrom } = {}) {
  const dir = join(out, 'functions', `${name}.func`)
  await vite.build({
    configFile: false,
    logLevel: 'warn',
    root: here,
    plugins: [emberSource({ from: emberFrom })],
    ssr: { noExternal: true, target: 'node' },
    build: {
      ssr: join(here, entry),
      outDir: dir,
      emptyOutDir: true,
      minify: false,
      rollupOptions: {
        output: { format: 'es', entryFileNames: 'index.mjs', codeSplitting: false },
      },
    },
  })
  writeFileSync(
    join(dir, '.vc-config.json'),
    `${JSON.stringify({ runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', maxDuration: 30 }, null, 2)}\n`,
  )
}

/**
 * The code of the template syntax demo, from the real compiler and codemod (their builds): the
 * template that Ember gets, and the module that `veneer adopt` writes. `veneer eject` writes
 * the stock form back with the same compiler.
 */
async function templateSyntax() {
  const { TEMPLATE, STOCK } = await import(join(here, 'template-syntax/source.mjs'))
  const { rewriteLiterals } = await import(join(root, 'packages/compiler/dist/index.js'))
  const { rewriteModule } = await import(join(root, 'packages/codemod/dist/index.js'))
  const adopted = rewriteModule(STOCK, 'card.gjs', { removeImports: true })
  if (adopted.status !== 'rewritten') throw new Error(`veneer adopt: ${adopted.status}`)
  const generated = {
    source: TEMPLATE,
    compiled: rewriteLiterals(TEMPLATE),
    stock: STOCK,
    adopted: adopted.code,
  }
  writeFileSync(
    join(here, 'template-syntax/generated.json'),
    `${JSON.stringify(generated, null, 2)}\n`,
  )
}

/**
 * The code of step 4 of the typed routing demo: the route types that `veneer-routes generate`
 * writes from router.mjs, and the error that tsc gives for a wrong route name. Both are real: the
 * build runs the CLI and the TypeScript compiler, and stops when tsc finds no error.
 */
async function typedRouting() {
  const dir = join(here, '.vercel', 'tsc')
  mkdirSync(dir, { recursive: true })
  const types = join(dir, 'veneer-routes.d.ts')
  execFileSync(
    process.execPath,
    [
      join(root, 'packages/router/dist/cli.js'),
      'generate',
      '--router',
      'demos/typed-routing/router.mjs',
      '--out',
      types,
    ],
    { cwd: root, stdio: 'ignore' },
  )
  const { WRONG_ROUTE } = await import(join(here, 'typed-routing/step4.mjs'))
  const code = join(dir, 'wrong-route.ts')
  writeFileSync(code, WRONG_ROUTE)
  const ts = require('typescript')
  const base = ts.parseJsonConfigFileContent(
    ts.readConfigFile(join(root, 'tsconfig.base.json'), ts.sys.readFile).config,
    ts.sys,
    root,
  ).options
  const program = ts.createProgram([code, join(root, 'types/ember.d.ts')], {
    ...base,
    noEmit: true,
  })
  const errors = ts.getPreEmitDiagnostics(program).filter(d => d.file?.fileName === code)
  if (errors.length === 0) throw new Error('typed routing: tsc found no error in step 4')
  const tsc = ts.formatDiagnostics(errors, {
    getCanonicalFileName: name => name,
    getCurrentDirectory: () => dir,
    getNewLine: () => '\n',
  })
  const routeModels = /export interface RouteModels \{[\s\S]*?\n\}/.exec(
    readFileSync(types, 'utf8'),
  )[0]
  writeFileSync(
    join(here, 'typed-routing/generated.json'),
    `${JSON.stringify({ types: routeModels, code: WRONG_ROUTE, tsc }, null, 2)}\n`,
  )
}

/**
 * The server functions demo: `veneer manifest` writes the manifest of server-functions/functions.mjs,
 * and `veneer functions` writes the typed module from it, as a Node host and its Ember app do. The
 * Ember app imports the module, and step 1 shows both files.
 */
function serverFunctions() {
  const dir = join(here, '.vercel', 'server-functions')
  mkdirSync(dir, { recursive: true })
  const manifest = join(dir, 'server-functions.json')
  const module = join(dir, 'server-functions.ts')
  const veneer = (...args) =>
    execFileSync(process.execPath, [join(root, 'packages/codemod/dist/cli.js'), ...args], {
      cwd: root,
      stdio: 'ignore',
    })
  veneer('manifest', 'demos/server-functions/functions.mjs', '--out', manifest)
  veneer('functions', manifest, '--out', module)
  writeFileSync(
    join(here, 'server-functions/generated.json'),
    `${JSON.stringify({ manifest: readFileSync(manifest, 'utf8'), module: readFileSync(module, 'utf8') }, null, 2)}\n`,
  )
}

/**
 * The patched ember-source for the context sidecar: `ember-source/build.mjs` builds
 * @veneer-ts/ember-source at the ember-source version of the demos (the same build as the weekly
 * workflow), and the package goes to `.vercel/ember-source-veneer/node_modules/ember-source`.
 * A build that exists is used again. Gives the folder to resolve the Ember names from.
 */
function patchedEmberSource() {
  const base = join(here, '.vercel', 'ember-source-veneer')
  const pkg = join(base, 'node_modules', 'ember-source')
  const version = JSON.parse(
    readFileSync(join(here, 'node_modules/ember-source/package.json'), 'utf8'),
  ).version
  const built = existsSync(join(pkg, 'package.json'))
    ? JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8'))
    : null
  if (!built?.version?.startsWith(`${version}-veneer.`)) {
    rmSync(base, { recursive: true, force: true })
    execFileSync(
      process.execPath,
      [
        join(root, 'ember-source/build.mjs'),
        '--version',
        version,
        '--work',
        join(base, 'work'),
        '--out',
        join(base, 'dist'),
      ],
      { cwd: root, stdio: 'inherit' },
    )
    const record = JSON.parse(readFileSync(join(base, 'dist', 'build.json'), 'utf8'))
    mkdirSync(pkg, { recursive: true })
    execFileSync('tar', [
      '-xzf',
      join(base, 'dist', record.tarball),
      '-C',
      pkg,
      '--strip-components',
      '1',
    ])
    rmSync(join(base, 'work'), { recursive: true, force: true })
  }
  const manifest = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8'))
  if (
    !readFileSync(join(pkg, 'dist/prod/packages/@ember/helper/index.js'), 'utf8').includes(
      'createContext',
    )
  )
    throw new Error('the patched ember-source has no createContext')
  writeFileSync(
    join(here, 'args-context/generated.json'),
    `${JSON.stringify({ name: manifest.name, version: manifest.version }, null, 2)}\n`,
  )
  writeFileSync(join(base, 'package.json'), '{ "private": true }\n')
  return join(base, 'package.json')
}

rmSync(out, { recursive: true, force: true })
mkdirSync(join(out, 'static'), { recursive: true })
cpSync(join(here, 'static'), join(out, 'static'), { recursive: true })
await templateSyntax()
await typedRouting()
serverFunctions()
await browser({ dir: 'ssr-islands', path: 'ssr' }, ['framed', 'islands', 'rehydrate'])
await browser({ dir: 'template-syntax', path: 'syntax' }, ['framed', 'islands'])
await browser({ dir: 'typed-routing', path: 'routing' }, ['framed'])
await browser({ dir: 'args-context', path: 'context' }, ['framed', 'islands'])
await browser({ dir: 'server-functions', path: 'fn' }, ['framed', 'app'])
// The host imports the name and version of the patched package, so this comes first.
const patched = patchedEmberSource()
await func('host', 'host/function.mjs')
await func('api/sidecar', 'sidecar/function.mjs')
await func('api/context', 'sidecar/context-function.mjs', { emberFrom: patched })
writeFileSync(
  join(out, 'config.json'),
  `${JSON.stringify(
    {
      version: 3,
      routes: [
        { handle: 'filesystem' },
        { src: '^/api/context/(render|island|health)$', dest: '/api/context' },
        { src: '^/api/(render|island|health)$', dest: '/api/sidecar' },
        { src: '^/(.*)$', dest: '/host' },
      ],
    },
    null,
    2,
  )}\n`,
)
console.log(`demos: ${out}`)
