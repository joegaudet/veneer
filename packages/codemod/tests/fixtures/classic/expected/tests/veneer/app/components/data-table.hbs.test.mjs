// Written by veneer adopt. veneer eject removes this file.
//
// The Veneer build of app/components/data-table.hbs must give Ember the same template as before veneer adopt.
// Run: node --test "tests/veneer/**/*.test.mjs"
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { transformModule } from '@veneer-ts/compiler'

const file = 'app/components/data-table.hbs'
const root = join(import.meta.dirname, '../../../..')

// app/components/data-table.hbs before veneer adopt.
const original = `{{#each @rows as |row hash|}}
  <Row @cells={{array row.a row.b}} @meta={{hash id=hash}} />
{{/each}}
{{yield (hash header=(component "data-table/header" columns=(array "a" "b")))}}
`

test('app/components/data-table.hbs: the Veneer compiler reads each literal', () => {
  const source = readFileSync(join(root, file), 'utf8')
  assert.doesNotThrow(() => transformModule(source, file))
})

test('app/components/data-table.hbs: the Veneer build is the template from before veneer adopt', () => {
  const source = readFileSync(join(root, file), 'utf8')
  assert.equal(transformModule(source, file).code, original)
})
