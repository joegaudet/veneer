import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { check } from './workbench-footer/footer.mjs'

test('the Workbench footer is current', () => {
  assert.deepEqual(check(fileURLToPath(new URL('..', import.meta.url))), [])
})
