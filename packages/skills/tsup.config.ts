import { defineConfig } from 'tsup'

// JS only: `tsc --build` writes the declarations next to it. The CLI (the `veneer-skills` bin) runs in
// Node: src/cli.ts starts with a hashbang, and tsup keeps it.
export default defineConfig({
  entry: ['src/index.ts', 'src/cli.ts'],
  // ESM only: every target loads it, Node 22 included (`require(esm)`).
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  dts: false,
  sourcemap: true,
  clean: false,
  treeshake: true,
})
