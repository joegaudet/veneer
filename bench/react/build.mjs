// node react/build.mjs
//
// Builds the SSR bundle of the React variant: react/dist/ssr.js, one ES module with the app and
// the production build of react-dom/server. NODE_ENV is "production" in the bundle, so React
// loads its production build (react-dom/server.node.js picks the file by NODE_ENV). The bundle is
// minified, as the bundles of the other variants are.
import { build } from 'esbuild'

await build({
  entryPoints: [new URL('./ssr.jsx', import.meta.url).pathname],
  outfile: new URL('./dist/ssr.js', import.meta.url).pathname,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  minify: true,
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  // react-dom/server is CommonJS and calls require() for Node modules (util, stream, crypto).
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
  logLevel: 'warning',
})
console.log('react/dist/ssr.js')
