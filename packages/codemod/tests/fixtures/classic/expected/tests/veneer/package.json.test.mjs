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

test('package.json: the test:veneer script runs these tests', () => {
  assert.equal(pkg.scripts?.['test:veneer'], 'node --test "tests/veneer/**/*.test.mjs"')
})
