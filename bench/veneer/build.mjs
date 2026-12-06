// node veneer/build.mjs
//
// Builds the SSR bundle of the Veneer variant: veneer/dist/ssr.js, one ES module with the app,
// the shared components, ember-source (the production build) and the Ember renderer of
// @veneer-ts/ssr. A Veneer app in production loads a Vite SSR bundle. This build uses esbuild,
// but the code in the bundle is the same: precompiled templates and the production build of
// ember-source.
//
// The templates compile as in the classic build of the FastBoot variant, with the same packages
// and versions (see bench/pnpm-lock.yaml):
// - content-tag converts each `<template>` of a .gjs file to a `template()` call, as
//   ember-template-imports 4.4.0 does (src/preprocessor-plugin.js).
// - babel-plugin-ember-template-compilation precompiles each `template()` call, with the template
//   compiler of ember-source, as ember-cli-htmlbars 7.0.1 does (lib/ember-addon-main.js:
//   `compilerPath`, `templateCompilerPath()`).
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { transformAsync } from '@babel/core'
import { Preprocessor } from 'content-tag'
import { build } from 'esbuild'

const require = createRequire(import.meta.url)
const bench = fileURLToPath(new URL('..', import.meta.url))

// ember-cli-htmlbars 7.0.1 resolves the compiler from the app with the exports map of
// ember-source 7: `ember-source/ember-template-compiler/index.js` (lib/ember-addon-main.js).
const templateCompilation = [
  require.resolve('babel-plugin-ember-template-compilation'),
  { compilerPath: require.resolve('ember-source/ember-template-compiler/index.js') },
]

const preprocessor = new Preprocessor()

/** Compiles each .gjs file: content-tag, then the template compilation plugin of Babel. */
const gjs = {
  name: 'gjs',
  setup(builder) {
    builder.onLoad({ filter: /\.gjs$/ }, async args => {
      const source = await readFile(args.path, 'utf8')
      const { code } = preprocessor.process(source, { filename: args.path })
      const result = await transformAsync(code, {
        filename: args.path,
        babelrc: false,
        configFile: false,
        plugins: [templateCompilation],
      })
      return { contents: result.code, loader: 'js' }
    })
  },
}

// The bare module names that ember-source serves: the table of @veneer-ts/ssr
// (packages/ssr/src/ember-names.ts), which its Node hooks use. A bundler (Embroider) maps them
// to ember-source. A name that ember-source does not have (for example @simple-dom/serializer)
// resolves as usual.
const IN_EMBER_SOURCE =
  /^(?:@ember\/|@glimmer\/(?!component(?:\/|$))|@simple-dom\/|ember-template-compiler(?:\/|$)|rsvp$|backburner\.js$|router_js$|route-recognizer$|dag-map$)/

/** Resolves each Ember name to the one copy of ember-source of the benchmark. */
const emberNames = {
  name: 'ember-names',
  setup(builder) {
    // An esbuild filter is a Go regular expression, with no look-ahead: the filter is wide, and
    // the callback checks the table.
    builder.onResolve({ filter: /^[@a-z]/ }, async args => {
      if (!IN_EMBER_SOURCE.test(args.path)) return undefined
      for (const candidate of [
        `ember-source/${args.path}/index.js`,
        `ember-source/${args.path}.js`,
      ]) {
        const result = await builder.resolve(candidate, { kind: args.kind, resolveDir: bench })
        if (result.errors.length === 0) return { path: result.path }
      }
      return undefined
    })
  },
}

const started = performance.now()
await build({
  absWorkingDir: bench,
  entryPoints: { ssr: 'veneer/ssr.js' },
  outdir: 'veneer/dist',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  // The production build of ember-source: the "production" condition of its exports map.
  conditions: ['production'],
  resolveExtensions: ['.gjs', '.js', '.mjs', '.json'],
  // The classic build minifies too (ember-cli-terser and webpack). The renderer compares the
  // name of an error (`UnrecognizedURLError`), so the names stay.
  minify: true,
  keepNames: true,
  plugins: [emberNames, gjs],
  logLevel: 'warning',
})
console.log(`veneer/dist/ssr.js: built in ${Math.round(performance.now() - started)} ms`)
