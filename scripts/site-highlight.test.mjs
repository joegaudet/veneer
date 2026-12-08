import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { demoPages, guidePages, highlightPage, text } from './site-highlight.mjs'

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
