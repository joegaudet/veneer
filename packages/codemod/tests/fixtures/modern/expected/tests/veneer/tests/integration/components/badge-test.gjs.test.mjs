// Written by veneer adopt. veneer eject removes this file.
//
// The Veneer build of tests/integration/components/badge-test.gjs must give Ember the same template as before veneer adopt.
// Run: node --test "tests/veneer/**/*.test.mjs"
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { transformModule } from '@veneer-ts/compiler'

const file = 'tests/integration/components/badge-test.gjs'
const root = join(import.meta.dirname, '../../../../..')

// tests/integration/components/badge-test.gjs before veneer adopt.
const original = `import { module, test } from 'qunit';
import { setupRenderingTest } from 'ember-qunit';
import { render } from '@ember/test-helpers';
import { hash } from '@ember/helper';
import Badge from 'modern-app/components/badge';

module('Integration | Component | badge', function (hooks) {
  setupRenderingTest(hooks);

  test('it yields the label', async function (assert) {
    await render(<template>
      <Badge @role="admin" as |b|>{{b.label}}</Badge>
      {{#let (hash a=1) as |h|}}{{h.a}}{{/let}}
    </template>);
    assert.dom('.badge').hasText('ADMIN');
  });
});
`

// The Veneer build is the file from before veneer adopt with these changes. Each change
// is at a line and a column of the file from before veneer adopt.
// - The import of array or hash from '@ember/helper' goes. In ember-source 7.1 and
//   later, array and hash are keywords in strict mode, so the template needs no import.
const changes = [
  { line: 4, column: 1, remove: "import { hash } from '@ember/helper';\n", insert: "" },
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

test('tests/integration/components/badge-test.gjs: the Veneer compiler reads each literal', () => {
  const source = readFileSync(join(root, file), 'utf8')
  assert.doesNotThrow(() => transformModule(source, file))
})

test('tests/integration/components/badge-test.gjs: the Veneer build is the template from before veneer adopt', () => {
  const source = readFileSync(join(root, file), 'utf8')
  assert.equal(transformModule(source, file).code, withChanges(original))
})
