import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fencePairs } from './code-variants/code-variants.mjs'
import { demoPages, guidePages, highlightPage, text, variantsPage } from './site-highlight.mjs'

const page = readFileSync(new URL('../docs/site/index.html', import.meta.url), 'utf8')

test('highlightPage colors a block and keeps its text, also on a second run', async () => {
  const html = '<pre data-lang="ts"><code>const a = 1 &lt; 2</code></pre>'
  const once = await highlightPage(html)
  assert.match(once, /<span style="color:#[0-9a-fA-F]{6}">/)
  assert.equal(text(once), 'const a = 1 < 2')
  assert.equal(await highlightPage(once), once)
})

test('each code block of the landing page names its language and is highlighted', () => {
  // The panes of the hero are a picture of the contract, with their own colors.
  const blocks = [...page.matchAll(/<pre(?![^>]*class="pane)([^>]*)>([\s\S]*?)<\/pre>/g)].filter(
    ([whole]) => !/^<pre>\{/.test(whole),
  )
  assert.ok(blocks.length >= 9, `only ${blocks.length} code blocks`)
  for (const [, attrs, body] of blocks) {
    assert.match(attrs, /data-lang="[\w-]+"/, `no data-lang: ${text(body).slice(0, 40)}`)
    assert.match(body, /<span style="color:#[0-9a-fA-F]{6}">/, text(body).slice(0, 40))
  }
})

test('each code block of each demo page is highlighted too', () => {
  assert.ok(demoPages.length >= 1, 'no demo page')
  for (const file of demoPages) {
    const html = readFileSync(file, 'utf8')
    const blocks = [...html.matchAll(/<pre([^>]*)><code[^>]*>([\s\S]*?)<\/code><\/pre>/g)]
    assert.ok(blocks.length >= 1, `${file} has no code block`)
    for (const [, attrs, body] of blocks) {
      assert.match(attrs, /data-lang="[\w-]+"/, `${file}: ${text(body).slice(0, 40)}`)
      assert.match(
        body,
        /<span style="color:#[0-9a-fA-F]{6}">/,
        `${file}: ${text(body).slice(0, 40)}`,
      )
    }
  }
})

test('each code block of each guide page is highlighted too', () => {
  assert.ok(guidePages.length >= 1, 'no guide page')
  for (const file of guidePages) {
    const html = readFileSync(file, 'utf8')
    const blocks = [...html.matchAll(/<pre([^>]*)><code[^>]*>([\s\S]*?)<\/code><\/pre>/g)]
    assert.ok(blocks.length >= 1, `${file} has no code block`)
    for (const [, attrs, body] of blocks) {
      assert.match(attrs, /data-lang="[\w-]+"/, `${file}: ${text(body).slice(0, 40)}`)
      assert.match(
        body,
        /<span style="color:#[0-9a-fA-F]{6}">/,
        `${file}: ${text(body).slice(0, 40)}`,
      )
    }
  }
})

// A stand-in for rewriteModule of @veneer-ts/codemod: it changes (array 1) to [1].
const rewriteModule = source =>
  source.includes('(array 1)')
    ? { status: 'rewritten', code: source.replace('(array 1)', '[1]') }
    : { status: 'unchanged', skipped: [] }

/** The code of each variant of each group: [[veneer, stock], ...]. */
const variantsOf = html =>
  [...html.matchAll(/<!-- code-variants -->[\s\S]*?<!-- \/code-variants -->/g)].map(([group]) => [
    ...[...group.matchAll(/data-variant="(\w+)"[^>]*>[\s\S]*?<code>([\s\S]*?)<\/code>/g)].map(
      ([, name, body]) => `${name}: ${text(body)}`,
    ),
  ])

test('variantsPage gives a stock block a Veneer variant from the codemod, Veneer first', () => {
  const html = variantsPage(
    '<pre data-lang="hbs"><code>{{f (array 1)}}</code></pre>',
    rewriteModule,
  )
  assert.deepEqual(variantsOf(html), [['veneer: {{f [1]}}', 'stock: {{f (array 1)}}']])
  assert.match(html, /Veneer is not released yet\./)
  assert.doesNotMatch(html, /No change on Veneer\./)
  assert.match(html, /role="group" aria-label="Code variant"/)
  assert.match(html, /<button type="button" data-code-variant="veneer" aria-pressed="true">Veneer</)
})

test('variantsPage says "No change on Veneer." when the two variants are the same', () => {
  const html = variantsPage('<pre data-lang="sh"><code>pnpm add x</code></pre>', rewriteModule)
  assert.deepEqual(variantsOf(html), [['veneer: pnpm add x', 'stock: pnpm add x']])
  assert.match(html, /No change on Veneer\./)
})

test('variantsPage uses a hand-written veneer block after the stock block', () => {
  const source = [
    '<pre data-lang="ts"><code>router.urlFor(&#x27;post&#x27;, 1)</code></pre>',
    '<pre\n  data-lang="ts"\n  data-variant="veneer"\n><code>routes.urlFor(&#x27;post&#x27;, 1)</code></pre>',
  ].join('\n')
  const html = variantsPage(source, rewriteModule)
  assert.deepEqual(variantsOf(html), [
    ["veneer: routes.urlFor('post', 1)", "stock: router.urlFor('post', 1)"],
  ])
  assert.match(html, /data-source="hand"/)
})

test('variantsPage runs again on its own output, and keeps a hand-written variant', async () => {
  const source =
    '<pre data-lang="ts"><code>a &lt; b</code></pre>\n<pre data-lang="ts" data-variant="veneer"><code>c</code></pre>\n' +
    '<pre data-lang="hbs"><code>{{f (array 1)}}</code></pre>'
  const once = variantsPage(source, rewriteModule)
  const twice = variantsPage(await highlightPage(once), rewriteModule)
  assert.deepEqual(variantsOf(twice), variantsOf(once))
  assert.deepEqual(variantsOf(once), [
    ['veneer: c', 'stock: a < b'],
    ['veneer: {{f [1]}}', 'stock: {{f (array 1)}}'],
  ])
})

test('each code block of each page has a Veneer and a stock Ember variant, and the toggle script', () => {
  for (const file of [new URL('../docs/site/index.html', import.meta.url), ...demoPages]) {
    const html = readFileSync(file, 'utf8')
    const blocks = [...html.matchAll(/<pre\s+data-lang=/g)].length
    const groups = variantsOf(html)
    assert.ok(groups.length >= 1, `${file}: no code variants`)
    assert.equal(blocks, groups.length * 2, `${file}: a code block with no variant pair`)
    for (const group of groups)
      assert.deepEqual(
        group.map(v => v.split(':')[0]),
        ['veneer', 'stock'],
      )
    assert.match(
      html,
      /<script src="(\.\.\/)*code-variants\.js"><\/script>/,
      `${file}: no toggle script`,
    )
  }
})

test('each code example of the README has a stock Ember fence and a veneer fence', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
  const pairs = fencePairs(readme)
  assert.ok(pairs.length >= 1, 'no code example')
  for (const pair of pairs)
    assert.notEqual(pair.veneer, undefined, `${pair.lang}: ${pair.code.slice(0, 40)}`)
})
