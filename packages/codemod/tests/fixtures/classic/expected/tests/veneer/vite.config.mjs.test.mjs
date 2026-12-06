// Written by veneer adopt. veneer eject removes this file.
//
// vite.config.mjs must run veneerLiterals(), the Vite plugin of the Veneer compiler.
// Run: node --test "tests/veneer/**/*.test.mjs"
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { veneerLiterals } from '@veneer-ts/compiler/vite'

const config = readFileSync(join(import.meta.dirname, '../..', 'vite.config.mjs'), 'utf8')

test('vite.config.mjs imports veneerLiterals from @veneer-ts/compiler/vite', () => {
  assert.match(config, /import\s*\{[^}]*\bveneerLiterals\b[^}]*\}\s*from\s*['"]@veneer-ts\/compiler\/vite['"]/)
})

test('vite.config.mjs has veneerLiterals() in the plugins', () => {
  assert.match(config, /\bplugins\s*:\s*\[[\s\S]*?\bveneerLiterals\s*\(/)
})

test('veneerLiterals() runs before the plugins that compile the templates', () => {
  const plugin = veneerLiterals()
  assert.equal(plugin.name, 'veneer:literals')
  assert.equal(plugin.enforce, 'pre')
})
