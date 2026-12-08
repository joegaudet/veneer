#!/usr/bin/env node
// `pnpm site:highlight`: highlights the code blocks of the landing page (docs/site/index.html),
// of each demo page (docs/site/demos/<name>/index.html) and of each guide page
// (docs/site/guide/<name>/index.html)
// with Shiki, in the page itself, so that the page loads no highlighter from off the page.
// Each block names its language: `<pre data-lang="ts"><code>…</code></pre>`. The script reads
// the text of each block again, so you can run it after you change a block. The same script
// highlights the landing page of Lattice.
//
//   pnpm site:highlight

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { codeToHtml } from 'shiki'

const site = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'docs', 'site')
const demos = join(site, 'demos')

/** The `index.html` of each folder of `folder`. */
const pagesIn = folder =>
  existsSync(folder)
    ? readdirSync(folder, { withFileTypes: true })
        .filter(entry => entry.isDirectory() && existsSync(join(folder, entry.name, 'index.html')))
        .map(entry => join(folder, entry.name, 'index.html'))
    : []

/** The page of each demo: docs/site/demos/<name>/index.html. */
export const demoPages = pagesIn(demos)

/** The page of each guide: docs/site/guide/<name>/index.html. */
export const guidePages = pagesIn(join(site, 'guide'))

/** The landing page, each demo page and each guide page. */
const pages = [join(site, 'index.html'), ...demoPages, ...guidePages]

// The code blocks are dark in the two schemes, so one theme. Its tokens meet WCAG AA contrast on
// a dark background.
const THEME = 'github-dark-high-contrast'

/** The text of an HTML fragment: no tags, and the entities that the page uses decoded. */
export const text = fragment =>
  fragment
    .replace(/<[^>]+>/g, '')
    .replace(/&#x3C;|&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')

/** The page with each `<pre data-lang>` block highlighted. */
export async function highlightPage(html) {
  // Prettier can break the opening tag over lines, so allow white space in it.
  const blocks = /<pre\s+data-lang="([\w-]+)"\s*><code>([\s\S]*?)<\/code><\/pre>/g
  let out = html
  for (const [whole, lang, body] of html.matchAll(blocks)) {
    const shiki = await codeToHtml(text(body), { lang, theme: THEME })
    const tokens = shiki.match(/<code>([\s\S]*)<\/code>/)[1]
    out = out.replace(whole, `<pre data-lang="${lang}"><code>${tokens}</code></pre>`)
  }
  return out
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const page of pages) {
    writeFileSync(page, await highlightPage(readFileSync(page, 'utf8')))
    console.log(page.slice(site.length - 'docs/site'.length))
  }
}
