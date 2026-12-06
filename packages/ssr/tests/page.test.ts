import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fallbackPageHtml, pageHtml, stateScript, type PageHtmlOptions } from '@veneer-ts/ssr'

interface PageCase {
  name: string
  page: { head: string; body: string; state: { url: string; props: Record<string, unknown> } }
  options: PageHtmlOptions
  html: string
}

// A host in a different language can read the same cases: its page must have the same bytes.
const cases = JSON.parse(
  readFileSync(new URL('./fixtures/page-html.json', import.meta.url), 'utf8'),
) as PageCase[]

describe('pageHtml', () => {
  it('writes the document of the Rails layout: the head, the body and the state', () => {
    const state = { url: '/posts/1', props: { post: { title: 'Hello' } } }
    expect(pageHtml({ head: '<title>Hello</title>', body: '<main>Hello</main>', state })).toBe(
      [
        '<!DOCTYPE html>',
        '<html>',
        '  <head>',
        '    <meta charset="utf-8">',
        '    <meta name="viewport" content="width=device-width, initial-scale=1">',
        '    <title>Hello</title>',
        '  </head>',
        `  <body><main>Hello</main>${stateScript(state)}</body>`,
        '</html>',
        '',
      ].join('\n'),
    )
  })

  it('writes the style sheets and the module scripts of the app in the head', () => {
    const html = pageHtml(
      { head: '', body: '', state: { url: '/', props: {} } },
      { assets: { styles: ['/a.css', '/b.css'], scripts: ['/app.js'] } },
    )
    expect(html).toContain(
      '    <link rel="stylesheet" href="/a.css">\n' +
        '    <link rel="stylesheet" href="/b.css">\n' +
        '    <script type="module" src="/app.js"></script>\n' +
        '  </head>',
    )
  })

  it('puts the body in an element with the root id, as the Django template does', () => {
    const state = { url: '/', props: {} }
    const html = pageHtml({ head: '', body: '<p>Hi</p>', state }, { rootId: 'veneer-root' })
    expect(html).toContain(
      `<body><div id="veneer-root"><p>Hi</p></div>${stateScript(state)}</body>`,
    )
  })

  for (const { name, page, options, html } of cases) {
    it(`writes the bytes of the shared case: ${name}`, () => {
      expect(pageHtml(page, options)).toBe(html)
    })
  }
})

describe('fallbackPageHtml', () => {
  it('writes the page for the browser only: no head, an empty body and the state', () => {
    const state = { url: '/posts/1', props: { post: { title: 'Hello', tags: ['a', 'b'] } } }
    const options = { assets: { scripts: ['/assets/app.js'] } }
    expect(fallbackPageHtml(state, options)).toBe(
      cases.find(entry => entry.name === 'the page for the browser only (the fallback)')!.html,
    )
    expect(fallbackPageHtml(state, options)).toBe(pageHtml({ head: '', body: '', state }, options))
  })

  it('keeps the root element, so the app can render into it in the browser', () => {
    const state = { url: '/', props: {} }
    expect(fallbackPageHtml(state, { rootId: 'veneer-root' })).toContain(
      `<body><div id="veneer-root"></div>${stateScript(state)}</body>`,
    )
  })
})
