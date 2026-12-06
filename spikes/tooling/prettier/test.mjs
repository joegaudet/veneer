// Formats the fixtures with Prettier and checks:
// 1. stock Prettier (with prettier-plugin-ember-template-tag) fails on the Veneer forms, or
//    changes `this.#name` to `this.[#name]`;
// 2. with prettier-plugin-veneer, the output keeps each Veneer form;
// 3. the output is idempotent (format(output) === output);
// 4. the output means the same: the Veneer rewrite of the input and of the output give the same
//    stock template after a stock format.
// Run: env -u NODE_PATH node prettier/test.mjs (from tooling-spike/).
// API: `format(source, options)` of prettier, https://prettier.io/docs/api
import { format } from 'prettier'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { transformModule } from '../shared/veneer-map.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const tag = 'prettier-plugin-ember-template-tag'
const veneer = join(here, 'prettier-plugin-veneer.mjs')
const stock = (text, filepath) => format(text, { filepath, plugins: [tag] })
const withVeneer = (text, filepath) => format(text, { filepath, plugins: [tag, veneer] })

for (const name of ['forms.hbs', 'forms.gts']) {
  const filepath = join(here, 'fixtures', name)
  const input = readFileSync(filepath, 'utf8')
  console.log(`=== ${name}`)

  // 1. Stock Prettier.
  const errors = []
  const original = console.error
  console.error = (...args) => errors.push(String(args[0]).split('\n')[0])
  let stockOutput = null
  try {
    stockOutput = await stock(input, filepath)
  } catch (error) {
    errors.push(error.message.split('\n')[0])
  } finally {
    console.error = original
  }
  console.log('stock Prettier:', errors.length ? `error: ${errors[0]}` : 'no error')
  if (stockOutput?.includes('this.[#target]')) console.log('stock Prettier: changes this.#target to this.[#target]')

  // 2. Prettier with the Veneer plugin.
  const output = await withVeneer(input, filepath)
  writeFileSync(join(here, 'fixtures', name.replace('.', '.formatted.')), output)
  for (const form of ['{{["a", "b"]}}', '{{ { key: "date", dir: "desc" } }}', '{{`${@count} new`}}', '["Tom" "Katie" @person]', '{{hello="Hello" target="world"}}']) {
    assert.ok(output.includes(form), `${name}: the output has ${form}`)
  }
  if (name.endsWith('.gts')) {
    assert.ok(output.includes('{{this.#target}}'), 'the output keeps this.#target')
    assert.ok(output.includes('{{this.[#literal]}}'), 'the output keeps the escaped segment this.[#literal]')
  } else {
    assert.ok(output.includes('{{#each [{ name: "a" }, { name: "b" }] as |item|}}'), 'commas stay')
    assert.ok(output.includes('(greeting="Good night" target="sky")'), 'paren hash stays')
    assert.ok(output.includes('{{my-helper [`#${@id}`] label=`${(t "greeting")}, ${@name}`}}'), 'nested template strings stay')
  }

  // 3. Idempotent.
  assert.equal(await withVeneer(output, filepath), output, `${name}: idempotent`)

  // 4. The same meaning: compare the stock format of the two rewrites.
  const rewrite = text => transformModule(text, filepath).code
  assert.equal(await stock(rewrite(output), filepath), await stock(rewrite(input), filepath), `${name}: same rewrite`)
  console.log('prettier-plugin-veneer: keeps the Veneer forms, idempotent, same rewrite: OK')
}

// A private name alone: stock Prettier gives no error, but it changes the meaning.
{
  const filepath = join(here, 'fixtures', 'private.gts')
  const input = readFileSync(filepath, 'utf8')
  const stockOutput = await stock(input, filepath)
  console.log('=== private.gts')
  assert.ok(stockOutput.includes('{{this.[#target]}}'))
  console.log('stock Prettier: no error, but it writes {{this.[#target]}} (an escaped segment: Veneer does not rewrite it)')
  const output = await withVeneer(input, filepath)
  assert.ok(output.includes('{{this.#target}}'))
  assert.equal(await withVeneer(output, filepath), output)
  console.log('prettier-plugin-veneer: keeps {{this.#target}}, idempotent: OK')
}

// A template with no Veneer form: the plugin gives the same output as stock Prettier.
{
  const filepath = join(here, 'fixtures', 'plain.hbs')
  const input = readFileSync(filepath, 'utf8')
  assert.equal(await withVeneer(input, filepath), await stock(input, filepath))
  console.log('=== plain.hbs\nprettier-plugin-veneer: same output as stock Prettier: OK')
}

// Stock templates from other repos: the plugin gives the same output as stock Prettier.
for (const rel of [
  '../upstream/vsc-ember-syntax/tests/fixtures/component.hbs',
  '../upstream/vsc-ember-syntax/tests/fixtures/route-template.hbs',
  '../upstream/vsc-ember-syntax/tests/fixtures/template-components.gts',
  '../glint/app/src/control.gts',
]) {
  const filepath = join(here, rel)
  const input = readFileSync(filepath, 'utf8')
  assert.equal(await withVeneer(input, filepath), await stock(input, filepath), rel)
  console.log(`=== ${rel}\nprettier-plugin-veneer: same output as stock Prettier: OK`)
}
