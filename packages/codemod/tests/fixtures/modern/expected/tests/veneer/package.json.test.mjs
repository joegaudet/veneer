// Written by veneer adopt. veneer eject removes this file.
//
// package.json must have the packages of Veneer.
// Run: node --test "tests/veneer/**/*.test.mjs"
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

const pkg = JSON.parse(readFileSync(join(import.meta.dirname, '../..', 'package.json'), 'utf8'))

test('package.json: the Veneer packages are dev dependencies', () => {
  for (const name of ['@veneer-ts/compiler', '@veneer-ts/ember']) {
    assert.ok(pkg.devDependencies?.[name], `${name} is not in devDependencies`)
  }
})

// ember-source before veneer adopt. veneer eject gives it back.
const emberSourceBefore = '^7.4.2'

test('package.json: ember-source is the Veneer build of Ember', () => {
  const range = pkg.devDependencies?.['ember-source']
  assert.match(range, /^npm:@veneer-ts\/ember-source@/, `ember-source was ${emberSourceBefore}`)
})

test('package.json: the test:veneer script runs these tests', () => {
  assert.equal(pkg.scripts?.['test:veneer'], 'node --test "tests/veneer/**/*.test.mjs"')
})
