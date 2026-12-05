import { defineConfig } from 'tsup'

// JS only: `tsc --build` writes the declarations next to it. The app bundles the addon, so the
// `@ember/*` names stay bare: Embroider resolves them in the app.
export default defineConfig({
  entry: { index: 'src/index.ts', 'services/veneer': 'src/services/veneer.ts' },
  format: ['esm'],
  target: 'es2022',
  outDir: 'dist',
  dts: false,
  sourcemap: true,
  clean: false,
  treeshake: true,
  external: [/^@ember\//],
})
