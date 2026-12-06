// Written by veneer adopt. veneer eject removes this file.
//
// The Veneer build of app/components/badge.gts must give Ember the same template as before veneer adopt.
// Run: node --test "tests/veneer/**/*.test.mjs"
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { transformModule } from '@veneer-ts/compiler'

const file = 'app/components/badge.gts'
const root = join(import.meta.dirname, '../../../..')

// app/components/badge.gts before veneer adopt.
const original = `import Component from '@glimmer/component';
import { hash } from '@ember/helper';

interface BadgeSignature {
  Args: { role: string; style?: { color: string } };
  Blocks: { default: [{ label: string; tone: string }] };
}

export default class Badge extends Component<BadgeSignature> {
  get label(): string {
    return this.args.role.toUpperCase();
  }

  <template>
    <span class="badge">
      {{yield (hash label=this.label tone="info")}}
    </span>
  </template>
}
`

// The Veneer build is the file from before veneer adopt with these changes. Each change
// is at a line and a column of the file from before veneer adopt.
// - The import of array or hash from '@ember/helper' goes. In ember-source 7.1 and
//   later, array and hash are keywords in strict mode, so the template needs no import.
const changes = [
  { line: 2, column: 1, remove: "import { hash } from '@ember/helper';\n", insert: "" },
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

test('app/components/badge.gts: the Veneer compiler reads each literal', () => {
  const source = readFileSync(join(root, file), 'utf8')
  assert.doesNotThrow(() => transformModule(source, file))
})

test('app/components/badge.gts: the Veneer build is the template from before veneer adopt', () => {
  const source = readFileSync(join(root, file), 'utf8')
  assert.equal(transformModule(source, file).code, withChanges(original))
})
