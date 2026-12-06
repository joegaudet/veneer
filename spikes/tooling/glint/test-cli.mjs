// Runs stock `ember-tsc` and the prototype `veneer-tsc` on the test apps, and checks the
// diagnostics. Run: env -u NODE_PATH node glint/test-cli.mjs (from tooling-spike/).
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const here = dirname(fileURLToPath(import.meta.url))
const emberTsc = join(here, '../node_modules/@glint/ember-tsc/bin/ember-tsc.js')
const veneerTsc = join(here, 'veneer-tsc.mjs')

function run(bin, cwd) {
  const r = spawnSync(process.execPath, [bin, '--noEmit', '--pretty', 'false'], { cwd, encoding: 'utf8' })
  return { status: r.status, out: r.stdout + r.stderr }
}
const codes = out => out.split('\n').filter(l => /^src\/.*\(\d+,\d+\): error/.test(l)).map(l => l.replace(/: error (TS\d+):.*/, ' $1'))

const stock = run(emberTsc, join(here, 'app'))
console.log('stock ember-tsc on app/:', stock.out.includes('No interpolated values in template strings') ? 'CRASH (No interpolated values in template strings)' : codes(stock.out))
assert.match(stock.out, /No interpolated values in template strings/)

const veneer = run(veneerTsc, join(here, 'app'))
console.log('veneer-tsc on app/:\n' + veneer.out)
assert.deepEqual(codes(veneer.out), [
  'src/broken.gts(6,33) TS2339', // this.missing in ["a", this.missing]
  'src/errors.gts(6,15) TS2322', // [1, "b"] is not string[]
  'src/errors.gts(7,36) TS2322', // dir: "sideways"
  'src/errors.gts(8,13) TS2741', // {{hello="Hello"}} has no target
])
assert.doesNotMatch(veneer.out, /veneer-forms\.gts|plain\.gjs|parts\.gts/)

const bad = run(veneerTsc, join(here, 'app-bad'))
console.log('veneer-tsc on app-bad/:\n' + bad.out)
assert.deepEqual(codes(bad.out), ['src/bad-literal.gts(7,12) TS0'])
console.log('OK')
