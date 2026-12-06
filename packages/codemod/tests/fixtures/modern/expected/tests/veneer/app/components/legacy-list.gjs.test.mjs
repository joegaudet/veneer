// Written by veneer adopt. veneer eject removes this file.
//
// The Veneer build of app/components/legacy-list.gjs must give Ember the same template as before veneer adopt.
// Run: node --test "tests/veneer/**/*.test.mjs"
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { transformModule } from '@veneer-ts/compiler'

const file = 'app/components/legacy-list.gjs'
const root = join(import.meta.dirname, '../../../..')

// app/components/legacy-list.gjs before veneer adopt.
const original = `import { hash } from './utils/my-hash';

// This module imports a different hash, so the (hash) call stays.
<template>
  {{#let (hash items=(array 1 2 3)) as |list|}}
    {{list.items.length}}
  {{/let}}
</template>
`

test('app/components/legacy-list.gjs: the Veneer compiler reads each literal', () => {
  const source = readFileSync(join(root, file), 'utf8')
  assert.doesNotThrow(() => transformModule(source, file))
})

test('app/components/legacy-list.gjs: the Veneer build is the template from before veneer adopt', () => {
  const source = readFileSync(join(root, file), 'utf8')
  assert.equal(transformModule(source, file).code, original)
})
