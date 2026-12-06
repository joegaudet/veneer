// Lints lint/fixtures/forms.gts with ESLint, eslint-plugin-ember (the `template-lint-migration`
// config and the gts config), stock and with the Veneer processor.
// Run: env -u NODE_PATH node lint/test-eslint.mjs (from tooling-spike/).
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const here = dirname(fileURLToPath(import.meta.url))
const eslint = join(here, '../node_modules/eslint/bin/eslint.js')
function run(veneer) {
  const r = spawnSync(process.execPath, [eslint, '--format', 'json', 'forms.gts', 'parts.gts'], {
    cwd: join(here, 'fixtures'),
    encoding: 'utf8',
    env: { ...process.env, VENEER: veneer ? '1' : '0' },
  })
  const json = JSON.parse(r.stdout.slice(r.stdout.indexOf('[')))
  return json.flatMap(file =>
    file.messages.map(m => `${file.filePath.split('/').pop()}:${m.line}:${m.column} ${m.ruleId ?? '(parse)'}: ${m.message.split('\n')[0].slice(0, 60)}`),
  )
}
const stock = run(false)
console.log('stock:', stock)
assert.match(stock[0], /^forms\.gts:undefined:undefined \(parse\): Parsing error/)
const veneer = run(true)
console.log('veneer:', veneer)
assert.deepEqual(veneer, [
  'forms.gts:14:48 ember/template-no-inline-styles: Inline styles are not allowed',
  'forms.gts:15:22 ember/template-no-action: Do not use `action` as (action ...) — deprecated in Ember 5.',
])
console.log('OK')
