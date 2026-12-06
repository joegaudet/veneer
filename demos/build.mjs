// `pnpm --filter veneer-demos build`: builds the demos into the Build Output API folder of Vercel,
// `.vercel/output` (https://vercel.com/docs/build-output-api). Vercel deploys that folder as it
// is, and `serve.mjs` runs the same files on the laptop and in the gate.
//
//   static/                 demo.css and the browser bundles (/ssr/assets/*.js)
//   functions/host.func     the Hono host (each other path)
//   functions/api/sidecar.func   the render sidecar (/api/render, /api/island, /api/health)
//
// Run it after `pnpm build`: the bundles use the build of the @veneer-ts packages.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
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
const emberSource = () => ({
  name: 'veneer:ember-source',
  enforce: 'pre',
  async resolveId(source, importer) {
    // As Node does, simple-dom loads from its CommonJS `main`. Its `module` files are not
    // complete: the ES build of @simple-dom/document 1.4.0 has only a default export, so
    // `export { createDocument }` of simple-dom fails there.
    if (/^(simple-dom|@simple-dom\/[\w-]+)$/.test(source))
      return createRequire(importer ?? ssrPackage).resolve(source)
    if (await this.resolve(source, importer, { skipSelf: true })) return null
    for (const from of [importer, ssrPackage])
      for (const candidate of emberSourceCandidates(source)) {
        const resolved = await this.resolve(candidate, from, { skipSelf: true })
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

/** One Node function: one ESM file with each dependency in it, and its .vc-config.json. */
async function func(name, entry) {
  const dir = join(out, 'functions', `${name}.func`)
  await vite.build({
    configFile: false,
    logLevel: 'warn',
    root: here,
    plugins: [emberSource()],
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

rmSync(out, { recursive: true, force: true })
mkdirSync(join(out, 'static'), { recursive: true })
cpSync(join(here, 'static'), join(out, 'static'), { recursive: true })
await templateSyntax()
await browser({ dir: 'ssr-islands', path: 'ssr' }, ['framed', 'islands', 'rehydrate'])
await browser({ dir: 'template-syntax', path: 'syntax' }, ['framed', 'islands'])
await func('host', 'host/function.mjs')
await func('api/sidecar', 'sidecar/function.mjs')
writeFileSync(
  join(out, 'config.json'),
  `${JSON.stringify(
    {
      version: 3,
      routes: [
        { handle: 'filesystem' },
        { src: '^/api/(render|island|health)$', dest: '/api/sidecar' },
        { src: '^/(.*)$', dest: '/host' },
      ],
    },
    null,
    2,
  )}\n`,
)
console.log(`demos: ${out}`)
