// node experiments/ember-url-scheme.mjs
//
// Glimmer checks the protocol of each dynamic href (to block `javascript:` links). In
// ember-source 7.4.2 (dist/prod/packages/shared-chunks/api-B3M8aF1d.js, findProtocolForURL), it
// calls `new URL(value)` when the global URL is a function, as on Node and in browsers, and a
// relative link such as /posts/42 throws. ember.js #21826 (merged 2026-12-05, not in a release
// yet) checks for a scheme first; Veneer carries it as ember-source/patches/0003. This experiment
// times the render of the Veneer bundle as it is, and with the check of #21826 put into the same
// place. Each build renders in its own process: a warm-up, then RENDERS renders of one page. The
// two builds alternate, RUNS times, and the medians are compared.
import { execFileSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const RUNS = 5
const RENDERS = 300
const here = fileURLToPath(new URL('.', import.meta.url))
const bundle = fileURLToPath(new URL('../veneer/dist/ssr.js', import.meta.url))
const SLOW = 'try{return new t(e).protocol}catch{return":"}'
// URL_SCHEME and hasURLScheme of #21826 (packages/@glimmer/runtime/lib/dom/sanitized-values.ts).
const FAST = `if(!/^[\\u0000-\\u0020]*[a-zA-Z][a-zA-Z0-9+.\\t\\n\\r-]*:/u.test(e))return":";${SLOW}`

const source = readFileSync(bundle, 'utf8')
if (source.split(SLOW).length !== 2)
  throw new Error('the bundle has no protocol check of this form')
const builds = { 'ember-source 7.4.2': bundle, 'with #21826': `${here}ssr.21826.js` }
writeFileSync(builds['with #21826'], source.replace(SLOW, FAST))

const timer = `
const { render } = await import(process.argv[1])
const { propsFor } = await import(process.argv[2])
const url = process.argv[3]
const request = () => ({ url, headers: {}, props: JSON.parse(JSON.stringify(propsFor(url))) })
for (let i = 0; i < 50; i++) await render(request())
const t = performance.now()
for (let i = 0; i < ${RENDERS}; i++) await render(request())
console.log((performance.now() - t) / ${RENDERS})`
const props = fileURLToPath(new URL('../servers/props.mjs', import.meta.url))
const median = values => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]
const render = (file, page) =>
  execFileSync(process.execPath, ['--input-type=module', '-e', timer, file, props, page], {
    encoding: 'utf8',
  })

try {
  // The fix must not change the HTML: the same answer for each page before the timing.
  for (const page of ['/about', '/posts', '/posts/42']) {
    const html = file =>
      execFileSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          `const { render } = await import(process.argv[1]); const { propsFor } = await import(process.argv[2]); const r = await render({ url: process.argv[3], headers: {}, props: propsFor(process.argv[3]) }); console.log(r.body)`,
          file,
          props,
          page,
        ],
        { encoding: 'utf8' },
      )
    if (html(bundle) !== html(builds['with #21826'])) throw new Error(`${page}: the HTML changed`)
  }
  for (const page of ['/about', '/posts', '/posts/42']) {
    const times = Object.fromEntries(Object.keys(builds).map(name => [name, []]))
    for (let run = 0; run < RUNS; run++)
      for (const [name, file] of Object.entries(builds))
        times[name].push(Number(render(file, page)))
    const [before, after] = Object.values(times).map(median)
    console.log(
      `${page}: ${before.toFixed(2)} ms with ember-source 7.4.2, ${after.toFixed(2)} ms with #21826 ` +
        `(${(100 * (after / before - 1)).toFixed(0)}% time)`,
    )
  }
} finally {
  rmSync(builds['with #21826'], { force: true })
}
