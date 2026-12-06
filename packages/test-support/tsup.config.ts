import { defineConfig } from 'tsup'

// JS only: `tsc --build` writes the declarations next to it. The `@ember/*` names stay bare: the
// test runner of the app (Vite, or the Node hooks of `@veneer-ts/ssr/register`) resolves them to
// ember-source.
export default defineConfig({
  entry: ['src/index.ts', 'src/ember.ts'],
  // ESM only: every target loads it, Node 22 included (`require(esm)`).
  format: ['esm'],
  target: 'es2022',
  dts: false,
  sourcemap: true,
  clean: false,
  treeshake: true,
  external: [/^@ember\//],
})
