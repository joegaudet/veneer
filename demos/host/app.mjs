// The Hono host of the demos. It renders through the render sidecar over HTTP, as a Rails or Django
// host does: `sidecarUrl` is the sidecar, `parentOrigin` is the one site that can frame the demos.
import { Hono } from 'hono'
import { createVeneer } from '@veneer-ts/hono'
import { createSidecarClient } from '@veneer-ts/ssr/fetch'
import { navFor } from '../nav.mjs'
import { currentLog, logged, logScript, pageEntry, withLog } from './log.mjs'
import syntax from '../template-syntax/generated.json'

const POST = { id: 42, title: 'Ship the spike', date: '2026-12-05', comments: 2 }

const HTML = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
const escape = text => String(text).replace(/[&<>"]/g, char => HTML[char])
const json = value => escape(JSON.stringify(value, null, 2))

/** A page of the host itself, with the same shell as a Veneer page. */
const shell = ({ title, body, script, nav = navFor('ssr') }) =>
  '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1">' +
  `<title>${escape(title)}</title><link rel="stylesheet" href="/demo.css">` +
  `<script type="module" src="${script}"></script></head><body>${nav}<main>${body}</main></body></html>`

export function createHost({ sidecarUrl, parentOrigin, token, timeout = 15_000 }) {
  // A cold start of the sidecar function can take some seconds.
  const client = createSidecarClient({ url: sidecarUrl, timeout, token })
  // The path of the sidecar, such as /api: each call goes to the request log of the page.
  const base = new URL(sidecarUrl).pathname.replace(/\/$/, '')
  const sidecar = {
    render: logged(`${base}/render`, client.render),
    renderIsland: logged(`${base}/island`, client.renderIsland),
  }
  const veneer = script =>
    createVeneer({
      render: sidecar.render,
      renderIsland: sidecar.renderIsland,
      lang: 'en',
      assets: { styles: ['/demo.css'], scripts: [script] },
    })
  const plain = veneer('/ssr/assets/framed.js')
  const rehydrating = veneer('/ssr/assets/rehydrate.js')
  const islands = veneer('/ssr/assets/islands.js')
  const meta = `<meta name="veneer-demo-parent" content="${escape(parentOrigin)}">`

  const app = new Hono()

  // Only the site can frame a demo, and the frame script reads the origin of the site here. Each
  // page also gets its request log, which the frame script sends to the explainer.
  app.use('*', (c, next) =>
    withLog(async () => {
      const start = performance.now()
      await next()
      if (c.res.headers.get('content-type')?.startsWith('text/html')) {
        const html = await c.res.text()
        const { pathname, search } = new URL(c.req.url)
        const page = pageEntry({
          method: c.req.method,
          path: `${pathname}${search}`,
          status: c.res.status,
          start,
          html,
        })
        const head = `${meta}${logScript([page, ...currentLog()])}</head>`
        c.res = new Response(html.replace('</head>', head), {
          status: c.res.status,
          headers: c.res.headers,
        })
      }
      c.res.headers.set('content-security-policy', `frame-ancestors ${parentOrigin}`)
    }),
  )

  app.get('/', c => c.redirect('/ssr/1'))
  app.get('/ssr', c => c.redirect('/ssr/1'))
  app.get('/ssr/', c => c.redirect('/ssr/1'))

  // Step 1: the request that the host sends for step 2, and the answer of the sidecar.
  app.get('/ssr/1', async c => {
    const request = {
      url: '/ssr/2',
      headers: { 'accept-language': c.req.header('accept-language') ?? 'en' },
      props: { post: POST },
    }
    const result = await sidecar.render(request)
    const path = `${base}/render`
    return c.html(
      shell({
        title: 'The request and the result',
        script: '/ssr/assets/framed.js',
        body:
          `<h2>The host asks the sidecar</h2><p class="label">POST ${escape(path)}</p>` +
          `<pre id="request">${json(request)}</pre>` +
          `<h2>The sidecar answers</h2><pre id="result">${json(result)}</pre>`,
      }),
    )
  })

  app.get('/ssr/2', c => plain.render(c, { post: POST }))

  // Step 3: a page of the host, with one island in it. Only the island loads Ember.
  app.get('/ssr/3', async c => {
    const island = await islands.island(c, 'PostLikes', { likes: 0 })
    return c.html(
      shell({
        title: POST.title,
        script: '/ssr/assets/islands.js',
        body:
          `<article><h1>${escape(POST.title)}</h1><p>Posted on ${POST.date}.</p>` +
          // A <div>, not a <p>: the island root is a <div>, which would close a paragraph.
          `<div class="meta">${POST.comments} comments · ${island}</div></article>`,
      }),
    )
  })

  app.get('/ssr/4', c => rehydrating.render(c, { post: POST }))

  // The template syntax demo: the code comes from the real compiler and codemod (build.mjs), and
  // the result is the island, rendered by the sidecar. Only step 3 boots it.
  app.get('/syntax', c => c.redirect('/syntax/1'))
  const syntaxPage = async (c, { script = '/syntax/assets/framed.js', code }) => {
    const island = await islands.island(c, 'SyntaxDemo', { count: 3 })
    return c.html(
      shell({
        title: 'Template syntax',
        nav: navFor('syntax'),
        script,
        body: `${code}<h2>The result, from the sidecar</h2>${island}`,
      }),
    )
  }
  app.get('/syntax/1', c =>
    syntaxPage(c, {
      code: `<h2>The template, in Veneer syntax</h2><pre id="source">${escape(syntax.source)}</pre>`,
    }),
  )
  app.get('/syntax/2', c =>
    syntaxPage(c, {
      code: `<h2>The template that Ember gets</h2><pre id="compiled">${escape(syntax.compiled)}</pre>`,
    }),
  )
  app.get('/syntax/3', c =>
    syntaxPage(c, {
      script: '/syntax/assets/islands.js',
      code: `<h2>The template that Ember gets</h2><pre id="compiled">${escape(syntax.compiled)}</pre>`,
    }),
  )
  app.get('/syntax/4', c =>
    c.html(
      shell({
        title: 'veneer adopt and veneer eject',
        nav: navFor('syntax'),
        script: '/syntax/assets/framed.js',
        body:
          `<h2>A stock Ember module</h2><pre id="stock">${escape(syntax.stock)}</pre>` +
          `<h2>After veneer adopt</h2><pre id="adopted">${escape(syntax.adopted)}</pre>` +
          '<p class="label">veneer eject writes the stock module back.</p>',
      }),
    ),
  )
  app.get('/health', c => c.text('ok'))
  return app
}
