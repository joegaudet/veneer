// The Hono host of the demos. It renders through the render sidecar over HTTP, as a Rails or Django
// host does: `sidecarUrl` is the sidecar, `parentOrigin` is the one site that can frame the demos.
import { Hono } from 'hono'
import { createVeneer } from '@veneer-ts/hono'
import { createSidecarClient } from '@veneer-ts/ssr/fetch'
import { NAV } from '../ssr-islands/nav.mjs'

const POST = { id: 42, title: 'Ship the spike', date: '2026-12-05', comments: 2 }

const HTML = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
const escape = text => String(text).replace(/[&<>"]/g, char => HTML[char])
const json = value => escape(JSON.stringify(value, null, 2))

/** A page of the host itself (steps 1 and 3), with the same shell as a Veneer page. */
const shell = ({ title, body, script }) =>
  '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1">' +
  `<title>${escape(title)}</title><link rel="stylesheet" href="/demo.css">` +
  `<script type="module" src="${script}"></script></head><body>${NAV}<main>${body}</main></body></html>`

export function createHost({ sidecarUrl, parentOrigin, timeout = 15_000 }) {
  // A cold start of the sidecar function can take some seconds.
  const sidecar = createSidecarClient({ url: sidecarUrl, timeout })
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

  // Only the site can frame a demo, and the frame script reads the origin of the site here.
  app.use('*', async (c, next) => {
    await next()
    if (c.res.headers.get('content-type')?.startsWith('text/html')) {
      const html = (await c.res.text()).replace('</head>', `${meta}</head>`)
      c.res = new Response(html, { status: c.res.status, headers: c.res.headers })
    }
    c.res.headers.set('content-security-policy', `frame-ancestors ${parentOrigin}`)
  })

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
    const path = `${new URL(sidecarUrl).pathname.replace(/\/$/, '')}/render`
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
          `<p>${POST.comments} comments · ${island}</p></article>`,
      }),
    )
  })

  app.get('/ssr/4', c => rehydrating.render(c, { post: POST }))
  app.get('/health', c => c.text('ok'))
  return app
}
