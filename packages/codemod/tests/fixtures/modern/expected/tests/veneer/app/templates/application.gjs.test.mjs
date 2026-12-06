// Written by veneer adopt. veneer eject removes this file.
//
// The Veneer build of app/templates/application.gjs must give Ember the same template as before veneer adopt.
// Run: node --test "tests/veneer/**/*.test.mjs"
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { transformModule } from '@veneer-ts/compiler'

const file = 'app/templates/application.gjs'
const root = join(import.meta.dirname, '../../../..')

// app/templates/application.gjs before veneer adopt.
const original = `import NavBar from '../components/nav-bar';

<template>
  <NavBar @links={{array "home" "about"}} />
  {{outlet}}
</template>
`

test('app/templates/application.gjs: the Veneer compiler reads each literal', () => {
  const source = readFileSync(join(root, file), 'utf8')
  assert.doesNotThrow(() => transformModule(source, file))
})

test('app/templates/application.gjs: the Veneer build is the template from before veneer adopt', () => {
  const source = readFileSync(join(root, file), 'utf8')
  assert.equal(transformModule(source, file).code, original)
})
