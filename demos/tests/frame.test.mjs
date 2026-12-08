import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parentOrigins } from '../frame.mjs'

test('the parent origins come from the meta tag, separated by spaces', () => {
  assert.deepEqual(parentOrigins('https://joegaudet.com https://ember-workbench.dev'), [
    'https://joegaudet.com',
    'https://ember-workbench.dev',
  ])
  assert.deepEqual(parentOrigins(' https://ember-workbench.dev '), ['https://ember-workbench.dev'])
})

test('no meta tag gives no parent', () => {
  assert.deepEqual(parentOrigins(undefined), [])
  assert.deepEqual(parentOrigins(''), [])
})
