// The Hono host of the demos. It renders through the render sidecar over HTTP, as a Rails or Django
// host does: `sidecarUrl` is the sidecar, `parentOrigin` is the one site that can frame the demos.
import { Hono } from 'hono'
import { getCookie } from 'hono/cookie'
import { createVeneer } from '@veneer-ts/hono'
import { createSidecarClient } from '@veneer-ts/ssr/fetch'
import { navFor } from '../nav.mjs'
import { currentLog, logged, logScript, pageEntry, withLog } from './log.mjs'
import syntax from '../template-syntax/generated.json'
import routing from '../typed-routing/generated.json'
import patched from '../args-context/generated.json'
import fn from '../server-functions/generated.json'
import * as functions from '../server-functions/functions.mjs'
import { addComment, readComments } from '../server-functions/comments.mjs'

const POST = { id: 42, title: 'Ship the spike', date: '2026-12-05', comments: 2 }

// The post of the server functions demo. The comments come from the cookie of the reader.
const FN_POST = { id: 42, title: 'Ship the spike' }

// A form post with no JavaScript is a navigation: the page after the 303 cannot see it. So the
// host keeps the entry of the post in this short cookie, and the next page puts it in its log.
const POSTED = 'veneer-demo-posted'

/** The log entry of the form post in the cookie, or null. Only the known fields, of the right type. */
function postedEntry(cookie) {
  try {
    const { path, ms, location } = JSON.parse(cookie)
    if (typeof path !== 'string' || !path.startsWith('/_veneer/fn/')) return null
    if (typeof ms !== 'number' || typeof location !== 'string') return null
    return {
      from: 'browser',
      to: 'host',
      method: 'POST',
      path,
      status: 303,
      ms,
      response: `Location: ${location}`,
    }
  } catch {
    return null
  }
}

const HTML = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
const escape = text => String(text).replace(/[&<>"]/g, char => HTML[char])
const json = value => escape(JSON.stringify(value, null, 2))

/** A page of the host itself, with the same shell as a Veneer page. */
const shell = ({ title, body, script, nav = navFor('ssr') }) =>
  '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1">' +
  `<title>${escape(title)}</title><link rel="stylesheet" href="/demo.css">` +
  `<script type="module" src="${script}"></script></head><body>${nav}<main>${body}</main></body></html>`

export function createHost({ sidecarUrl, parentOrigin, token, fetch, timeout = 15_000 }) {
  // A cold start of the sidecar function can take some seconds.
  const client = createSidecarClient({ url: sidecarUrl, timeout, token, fetch })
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
      const secure = new URL(c.req.url).protocol === 'https:' ? '; Secure' : ''
      if (c.req.method === 'POST' && c.res.status === 303) {
        const entry = {
          path: new URL(c.req.url).pathname,
          ms: Math.round((performance.now() - start) * 10) / 10,
          location: c.res.headers.get('location'),
        }
        c.res.headers.append(
          'set-cookie',
          `${POSTED}=${encodeURIComponent(JSON.stringify(entry))}; Path=/; HttpOnly; SameSite=Lax; Max-Age=60${secure}`,
        )
      }
      if (c.req.method === 'GET' && c.res.headers.get('content-type')?.startsWith('text/html')) {
        const cookie = getCookie(c, POSTED)
        const posted = cookie === undefined ? null : postedEntry(cookie)
        const html = await c.res.text()
        const { pathname, search } = new URL(c.req.url)
        const page = pageEntry({
          method: c.req.method,
          path: `${pathname}${search}`,
          status: c.res.status,
          start,
          html,
        })
        const log = [...(posted ? [posted] : []), page, ...currentLog()]
        const head = `${meta}${logScript(log)}</head>`
        c.res = new Response(html.replace('</head>', head), {
          status: c.res.status,
          headers: c.res.headers,
        })
        if (cookie !== undefined)
          c.res.headers.append('set-cookie', `${POSTED}=; Path=/; Max-Age=0${secure}`)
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
  // The typed routing demo: each step page has the HTML that the sidecar renders for one URL of
  // the Ember app, so the request window shows the real URL and the real answer.
  app.get('/routing', c => c.redirect('/routing/1'))
  const ember = async url => {
    const result = await sidecar.render({ url, headers: {}, props: {} })
    if (result.status !== 200) throw new Error(`${url}: the sidecar answered ${result.status}`)
    return result.body
  }
  const routingPage = (c, title, body) =>
    c.html(shell({ title, nav: navFor('routing'), script: '/routing/assets/framed.js', body }))
  app.get('/routing/1', async c =>
    routingPage(
      c,
      'The URL as typed values',
      '<h2>The URL</h2><p class="label" id="url">GET /routing/catalog?page=2&amp;tags=ember</p>' +
        `<h2>The values that the route gets</h2><div id="values">${await ember('/routing/catalog?page=2&tags=ember')}</div>`,
    ),
  )
  app.get('/routing/2', async c =>
    routingPage(
      c,
      'A bad value',
      '<h2>The URL</h2><p class="label">GET ?page=abc</p>' +
        `<h2>Stock Ember</h2><div id="stock">${await ember('/routing/stock?page=abc')}</div>` +
        `<h2>With @veneer-ts/query-params</h2><div id="veneer">${await ember('/routing/catalog?page=abc')}</div>`,
    ),
  )
  app.get('/routing/3', async c =>
    routingPage(
      c,
      'Typed links',
      `<h2>The URLs of the typed router</h2><div id="links">${await ember('/routing/links')}</div>`,
    ),
  )
  app.get('/routing/4', c =>
    routingPage(
      c,
      'A wrong route name',
      `<h2>The route types from veneer-routes</h2><pre id="types">${escape(routing.types)}</pre>` +
        `<h2>The code</h2><pre>${escape(routing.code)}</pre>` +
        `<h2>What tsc says</h2><pre id="tsc">${escape(routing.tsc)}</pre>`,
    ),
  )
  // The args and context demo. The context sidecar renders with the patched ember-source, which
  // has createContext. It has the same token as the other sidecar.
  const contextClient = createSidecarClient({
    url: `${sidecarUrl}/context`,
    timeout,
    token,
    fetch,
  })
  const context = {
    render: logged(`${base}/context/render`, contextClient.render),
    renderIsland: logged(`${base}/context/island`, contextClient.renderIsland),
  }
  const contextIslands = createVeneer({ ...context, lang: 'en' })
  const contextEmber = async url => {
    const result = await context.render({ url, headers: {}, props: {} })
    if (result.status !== 200)
      throw new Error(`${url}: the context sidecar answered ${result.status}`)
    return result.body
  }
  const contextPage = (c, title, body, script = '/context/assets/framed.js') =>
    c.html(shell({ title, nav: navFor('context'), script, body }))
  app.get('/context', c => c.redirect('/context/1'))
  app.get('/context/1', async c =>
    contextPage(
      c,
      'Spread an object',
      `<h2>The card, with the args of an object</h2>${await contextEmber('/context/spread')}`,
    ),
  )
  app.get('/context/2', async c =>
    contextPage(
      c,
      'Change an option',
      `<h2>An island: the args stay reactive</h2>${await contextIslands.island(c, 'OptionsCard', {})}`,
      '/context/assets/islands.js',
    ),
  )
  app.get('/context/3', async c =>
    contextPage(
      c,
      'Provide a theme',
      `<h2>The toolbar reads the theme, with no arg</h2>${await contextEmber('/context/theme')}` +
        `<p class="label" id="ember">Rendered with ${escape(patched.name)} ${escape(patched.version)}</p>`,
    ),
  )
  app.get('/context/4', async c =>
    contextPage(
      c,
      'Nest a provider',
      `<h2>The nearest Provide wins</h2>${await contextEmber('/context/nested')}`,
    ),
  )
  // The server functions demo. The live calls go to this Hono host only. The key of the comment
  // cookie is the token of the sidecar: a secret of the Vercel project, and new for each run of
  // serve.mjs.
  const commentKey = () => {
    if (!token) throw new Error('veneer-demos: VENEER_SIDECAR_TOKEN is not set')
    return token
  }
  const functionHost = createVeneer({
    render: sidecar.render,
    functions,
    // The store of the request: `createComment` adds a comment, and the route below sends the
    // new cookie with the answer, because the handler makes its own Response.
    context: c => ({
      async add(body) {
        const comments = await readComments(c.req.header('cookie'), commentKey())
        const secure = new URL(c.req.url).protocol === 'https:'
        const { comment, cookie } = await addComment(comments, body, commentKey(), { secure })
        c.set('commentCookie', cookie)
        return comment
      },
    }),
  })
  app.post('/_veneer/fn/:name', async c => {
    const response = await functionHost.functions(c)
    const cookie = c.get('commentCookie')
    if (cookie) response.headers.append('set-cookie', cookie)
    return response
  })
  const live = veneer('/fn/assets/app.js')
  const formOnly = veneer('/fn/assets/framed.js')
  const fnPage = async (c, host) =>
    host.render(c, {
      post: FN_POST,
      comments: await readComments(c.req.header('cookie'), commentKey()),
    })
  app.get('/fn', c => c.redirect('/fn/1'))
  app.get('/fn/1', c =>
    c.html(
      shell({
        title: 'Define a function',
        nav: navFor('fn', 5),
        script: '/fn/assets/framed.js',
        body:
          '<h2>The manifest that veneer manifest wrote</h2>' +
          `<pre id="manifest">${escape(fn.manifest)}</pre>` +
          '<h2>The typed module that veneer functions wrote</h2>' +
          `<pre id="module">${escape(fn.module)}</pre>`,
      }),
    ),
  )
  for (const n of [2, 3, 4]) app.get(`/fn/${n}`, c => fnPage(c, live))
  app.get('/fn/5', c => fnPage(c, formOnly))
  app.get('/health', c => c.text('ok'))
  return app
}
