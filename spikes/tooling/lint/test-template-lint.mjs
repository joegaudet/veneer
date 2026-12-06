// Lints the fixtures with stock ember-template-lint and with the Veneer wrapper.
// Run: env -u NODE_PATH node lint/test-template-lint.mjs (from tooling-spike/).
import TemplateLinter from 'ember-template-lint'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { verify } from './veneer-template-lint.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const fixtures = join(here, 'fixtures')
const linter = new TemplateLinter({ workingDir: fixtures })
const show = results =>
  [...results].sort((a, b) => (a.line ?? 0) - (b.line ?? 0) || (a.column ?? 0) - (b.column ?? 0)).map(r => `${r.line ?? '-'}:${r.column ?? '-'} ${r.rule ?? '(parse)'}: ${String(r.message).split('\n')[0].slice(0, 80)}`)

const actual = {}
for (const name of ['forms.hbs', 'forms.gts', 'bad.hbs']) {
  const filePath = join(fixtures, name)
  const source = readFileSync(filePath, 'utf8')
  console.log(`=== ${name}`)
  console.log('stock:  ', show(await linter.verify({ source, filePath })))
  actual[name] = show(await verify(linter, { source, filePath }))
  console.log('veneer: ', actual[name])
}
assert.deepEqual(actual['forms.hbs'], [
  '7:43 no-inline-styles: elements cannot have inline styles',
  '8:17 no-action: Do not use `action` as (action ...). Instead, use the `on` modifier and `fn` hel',
])
assert.deepEqual(actual['forms.gts'], [
  '14:47 no-inline-styles: elements cannot have inline styles',
  '15:21 no-action: Do not use `action` as (action ...). Instead, use the `on` modifier and `fn` hel',
])
assert.deepEqual(actual['bad.hbs'], ['2:5 veneer-literals: Two commas give an empty item. Remove one comma.'])
console.log('OK')
