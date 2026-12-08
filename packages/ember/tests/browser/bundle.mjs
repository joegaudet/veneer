// The Vite build of the browser tests: it bundles an entry with Ember for Chromium. The bare
// Ember names resolve with the table of @veneer-ts/ssr, as in vitest.config.ts.
import { createRequire } from 'node:module'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const packages = fileURLToPath(new URL('../../../', import.meta.url))
const require = createRequire(import.meta.url)
const ssrPackage = `${packages}ssr/package.json`
const { emberSourceCandidates } = await import(`${packages}ssr/src/ember-names.ts`)

/** Vite: the same table resolves the bare Ember names, as in vitest.config.ts. */
const emberSource = () => ({
  name: 'veneer:ember-source',
  enforce: 'pre',
  async resolveId(source, importer) {
    for (const from of [importer, ssrPackage])
      for (const candidate of emberSourceCandidates(source)) {
        const resolved = await this.resolve(candidate, from, { skipSelf: true })
        if (resolved) return resolved
      }
    return null
  },
})

/**
 * Bundles `entry` (a file in this folder) and gives the code. `@veneer-ts/ember` is the build of
 * the package. `aliases` adds other names, as `{ name: path }`.
 */
export async function bundle(entry, aliases = {}) {
  // Vite comes with vitest, a dev dependency of the root.
  const vite = createRequire(require.resolve('vitest/package.json'))('vite')
  const outDir = mkdtempSync(join(tmpdir(), 'veneer-browser-'))
  try {
    await vite.build({
      configFile: false,
      logLevel: 'warn',
      root: here,
      plugins: [emberSource()],
      resolve: {
        alias: [
          { find: /^@veneer-ts\/ember$/, replacement: `${packages}ember/dist/index.js` },
          ...Object.entries(aliases).map(([find, replacement]) => ({ find, replacement })),
        ],
      },
      build: {
        outDir,
        emptyOutDir: true,
        minify: false,
        lib: { entry: `${here}${entry}`, formats: ['es'], fileName: 'app' },
      },
    })
    const file = readdirSync(outDir).find(name => name.endsWith('.js') || name.endsWith('.mjs'))
    return readFileSync(join(outDir, file), 'utf8')
  } finally {
    rmSync(outDir, { recursive: true, force: true })
  }
}
