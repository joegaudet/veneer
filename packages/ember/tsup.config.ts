import { defineConfig } from 'tsup'

// JS only: `tsc --build` writes the declarations next to it. The app bundles the addon, so the
// `@ember/*` and `@glimmer/*` names stay bare: Embroider resolves them in the app, to the
// ember-source of the app (the `renamed-modules` of ember-source have `@glimmer/program`).
export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'services/veneer': 'src/services/veneer.ts',
    // Its own entry: `template()` can bring the template compiler, so only its users load it.
    'server-form': 'src/server-form.ts',
  },
  format: ['esm'],
  target: 'es2022',
  outDir: 'dist',
  dts: false,
  sourcemap: true,
  clean: false,
  treeshake: true,
  external: [/^@ember\//, /^@glimmer\//],
})
