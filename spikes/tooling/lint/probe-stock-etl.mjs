// Lints each file of lint/stock-probe with stock ember-template-lint and prints the results.
// Run: env -u NODE_PATH node lint/probe-stock-etl.mjs (from tooling-spike/).
import TemplateLinter from 'ember-template-lint'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const dir = join(dirname(fileURLToPath(import.meta.url)), 'stock-probe')
const linter = new TemplateLinter({ workingDir: dir })
for (const name of readdirSync(dir).filter(f => /\.(hbs|gts)$/.test(f)).sort()) {
  const filePath = join(dir, name)
  const results = await linter.verify({ source: readFileSync(filePath, 'utf8'), filePath })
  console.log(name.padEnd(22), results.length ? results.map(r => `${r.line}:${r.column} ${r.rule ?? '(parse)'} ${String(r.message).split('\n')[0].slice(0, 70)}`).join(' | ') : 'no result')
}
