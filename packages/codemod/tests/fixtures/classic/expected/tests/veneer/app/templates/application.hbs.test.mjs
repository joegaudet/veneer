// Written by veneer adopt. veneer eject removes this file.
//
// The Veneer build of app/templates/application.hbs must give Ember the same template as before veneer adopt.
// Run: node --test "tests/veneer/**/*.test.mjs"
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { transformModule } from '@veneer-ts/compiler'

const file = 'app/templates/application.hbs'
const root = join(import.meta.dirname, '../../../..')

// app/templates/application.hbs before veneer adopt.
const original = `{{page-title (concat "Classic" " | " this.model.name)}}

<NavBar @links={{array (hash label="Home" route="index") (hash label="About" route="about")}} />

{{outlet}}
`

test('app/templates/application.hbs: the Veneer compiler reads each literal', () => {
  const source = readFileSync(join(root, file), 'utf8')
  assert.doesNotThrow(() => transformModule(source, file))
})

test('app/templates/application.hbs: the Veneer build is the template from before veneer adopt', () => {
  const source = readFileSync(join(root, file), 'utf8')
  assert.equal(transformModule(source, file).code, original)
})
