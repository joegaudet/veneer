import { defineConfig } from 'tsup'

// JS only: `tsc --build` writes the declarations next to it. `hooks` is an entry of its own:
// `register` and the CLI load it by URL. `fetch` imports no Node built-in: it is for Deno,
// Workers and the Edge runtime (`tests/fetch-entry.test.ts`). `otel` is the only entry that imports
// `@opentelemetry/api`, an optional peer dependency.
export default defineConfig({
  entry: [
    'src/index.ts',
    'src/fetch.ts',
    'src/otel.ts',
    'src/ember.ts',
    'src/register.ts',
    'src/hooks.ts',
    'src/cli.ts',
  ],
  // ESM only: every target loads it, Node 22 included (`require(esm)`).
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  dts: false,
  sourcemap: true,
  clean: false,
  treeshake: true,
  // The Ember renderer imports Ember by its bare names (`@ember/renderer`): the app resolves
  // them to its own ember-source, with the Node hooks or with a bundler.
  external: [/^@ember\//],
})
