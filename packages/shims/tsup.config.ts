import { defineConfig } from 'tsup'

// JS only: `tsc --build` writes the declarations next to it. The shims import the bare Ember
// and Glimmer names that ember-source serves (`@ember/helper`, `@glimmer/runtime`). They stay
// bare: the bundler of the app resolves them to the ember-source of the app.
export default defineConfig({
  entry: ['src/index.ts'],
  // ESM only: every target loads it, Node 22 included (`require(esm)`).
  format: ['esm'],
  target: 'es2022',
  dts: false,
  sourcemap: true,
  clean: false,
  treeshake: true,
  external: [/^@ember\//, /^@glimmer\//],
})
