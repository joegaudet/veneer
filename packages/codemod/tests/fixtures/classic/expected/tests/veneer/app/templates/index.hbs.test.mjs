// Written by veneer adopt. veneer eject removes this file.
//
// The Veneer build of app/templates/index.hbs must give Ember the same template as before veneer adopt.
// Run: node --test "tests/veneer/**/*.test.mjs"
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { transformModule } from '@veneer-ts/compiler'

const file = 'app/templates/index.hbs'
const root = join(import.meta.dirname, '../../../..')

// app/templates/index.hbs before veneer adopt.
const original = `{{! The cards of the home page. (array) and (hash) in a comment do not change. }}
<h1 class="title">Home</h1>

{{#each (array "red" "green" "blue") as |color|}}
  <Swatch @color={{color}} @label={{concat "Color: " color}} />
{{/each}}

<Card
  @title="Welcome"
  @options={{hash
    collapsible=true
    tags=(array "new" "featured")
  }}
/>

{{!-- An object literal cannot have a positional argument, so this call stays. --}}
{{my-helper (hash "x" a=1)}}
`

// The Veneer build is the file from before veneer adopt with these changes. Each change
// is at a line and a column of the file from before veneer adopt.
// - A space after "{{" and before "}}" of an object that is a full mustache: the Veneer
//   build of `{{ { a: 1 } }}` is `{{ hash a=1 }}`. Glimmer ignores these spaces.
const changes = [
  { line: 10, column: 14, remove: "", insert: " " },
  { line: 13, column: 3, remove: "", insert: " " },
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

test('app/templates/index.hbs: the Veneer compiler reads each literal', () => {
  const source = readFileSync(join(root, file), 'utf8')
  assert.doesNotThrow(() => transformModule(source, file))
})

test('app/templates/index.hbs: the Veneer build is the template from before veneer adopt', () => {
  const source = readFileSync(join(root, file), 'utf8')
  assert.equal(transformModule(source, file).code, withChanges(original))
})
