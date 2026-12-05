import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { checkSite, localLinks } from './site-links.mjs'

test('localLinks keeps the links that stay on the site', () => {
  const html =
    '<a href="docs/">Plan</a><a href="https://github.com/joegaudet/veneer">GitHub</a>' +
    '<a href="#packages">Packages</a><img src="logo.svg"><pre><a href="nope.html"></a></pre>'
  assert.deepEqual(localLinks(html), ['docs/', 'logo.svg'])
})

test('checkSite names each local link with no file', () => {
  const site = mkdtempSync(join(tmpdir(), 'veneer-site-'))
  mkdirSync(join(site, 'docs'))
  writeFileSync(join(site, 'docs', 'index.html'), '')
  writeFileSync(join(site, 'index.html'), '<a href="docs/">Plan</a><img src="logo.svg">')
  assert.deepEqual(checkSite(site), ['logo.svg: docs/site/logo.svg is missing'])
  writeFileSync(join(site, 'logo.svg'), '<svg/>')
  assert.deepEqual(checkSite(site), [])
})
