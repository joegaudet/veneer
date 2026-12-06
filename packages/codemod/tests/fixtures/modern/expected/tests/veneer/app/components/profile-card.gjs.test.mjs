// Written by veneer adopt. veneer eject removes this file.
//
// The Veneer build of app/components/profile-card.gjs must give Ember the same template as before veneer adopt.
// Run: node --test "tests/veneer/**/*.test.mjs"
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { transformModule } from '@veneer-ts/compiler'

const file = 'app/components/profile-card.gjs'
const root = join(import.meta.dirname, '../../../..')

// app/components/profile-card.gjs before veneer adopt.
const original = `import { array, concat, fn, hash } from '@ember/helper';
import { on } from '@ember/modifier';
import Badge from './badge';

// A card with the badges of a profile. The (array) in this comment does not change.
<template>
  <div class="profile-card" title={{concat "Profile of " @name}}>
    {{#each (array "admin" "editor") as |role|}}
      <Badge @role={{role}} @style={{hash color="blue" size=(array 1 2)}} />
    {{/each}}
    <button type="button" {{on "click" (fn @onSelect (hash id=@id name=@name))}}>
      Select
    </button>
  </div>
</template>
`

// The Veneer build is the file from before veneer adopt with these changes. Each change
// is at a line and a column of the file from before veneer adopt.
// - A space after "{{" and before "}}" of an object that is a full mustache: the Veneer
//   build of `{{ { a: 1 } }}` is `{{ hash a=1 }}`. Glimmer ignores these spaces.
// - The import of array or hash from '@ember/helper' goes. In ember-source 7.1 and
//   later, array and hash are keywords in strict mode, so the template needs no import.
const changes = [
  { line: 1, column: 9, remove: " array, concat, fn, hash ", insert: " concat, fn " },
  { line: 9, column: 38, remove: "", insert: " " },
  { line: 9, column: 72, remove: "", insert: " " },
]

function withChanges(text) {
  const starts = [0]
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) starts.push(i + 1)
  let result = text
  for (const { line, column, remove, insert } of [...changes].reverse()) {
    const at = starts[line - 1] + column - 1
    assert.equal(result.slice(at, at + remove.length), remove)
    result = result.slice(0, at) + insert + result.slice(at + remove.length)
  }
  return result
}

test('app/components/profile-card.gjs: the Veneer compiler reads each literal', () => {
  const source = readFileSync(join(root, file), 'utf8')
  assert.doesNotThrow(() => transformModule(source, file))
})

test('app/components/profile-card.gjs: the Veneer build is the template from before veneer adopt', () => {
  const source = readFileSync(join(root, file), 'utf8')
  assert.equal(transformModule(source, file).code, withChanges(original))
})
