// The route handlers of `@veneer-ts/next` in the Vercel Edge runtime (`edge-runtime`), as a
// service worker script. The handlers are the ones that the files of an App Router app export:
//
// - app/islands/[name]/route.ts and app/down/islands/[name]/route.ts: the island
// - app/[[...path]]/route.ts and app/down/[[...path]]/route.ts: the page, with `veneer.page()`
// - the same routes under app/token, app/token-none and app/token-wrong: a sidecar that needs a
//   token, with the token of `process.env.VENEER_TOKEN`, with no token and with WRONG_TOKEN
//
// `dispatch()` calls them as Next.js does: with a `NextRequest`, and the context `{ params }`
// (a promise). When a handler throws, Next.js answers 500: here the text has the error.
// `NextRequest` comes from the module that `next/server` exports it from
// (`next/server.d.ts`). The URLs of the sidecar come from `process.env`.
import { NextRequest } from 'next/dist/server/web/spec-extension/request'
import { createSidecarClient } from '@veneer-ts/ssr/fetch'
import { createVeneer } from '../../dist/index.js'
import {
  ISLAND_PROPS,
  OPTIONS,
  PAGE_PROPS,
  WRONG_TOKEN,
} from '../../../ssr/tests/runtimes/fixtures.mjs'

const warnings = []
const logger = { warn: message => void warnings.push(message) }

function routes(url, token) {
  const { render, renderIsland } = createSidecarClient({ url, token })
  const veneer = createVeneer({ render, renderIsland, ...OPTIONS, logger })
  return {
    page: veneer.page(() => PAGE_PROPS),
    async island(request, { params }) {
      const { name } = await params
      const markup = await veneer.island(name, ISLAND_PROPS, { headers: request.headers })
      return new Response(`<section>${markup}</section>`, {
        headers: { 'content-type': 'text/html; charset=utf-8' },
      })
    },
  }
}

const { env } = globalThis.process
const live = routes(env.VENEER_URL)
// The first segment of the path selects the handlers. Each other path goes to `live`.
const prefixes = {
  down: routes(env.VENEER_DOWN_URL),
  token: routes(env.VENEER_TOKEN_URL, env.VENEER_TOKEN),
  'token-none': routes(env.VENEER_TOKEN_URL),
  'token-wrong': routes(env.VENEER_TOKEN_URL, WRONG_TOKEN),
}

const json = value =>
  new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } })

async function dispatch(incoming) {
  const request = new NextRequest(incoming)
  const path = request.nextUrl.pathname
  if (path === '/runtime') return new Response(globalThis.EdgeRuntime)
  if (path === '/warnings') return json(warnings)
  if (path === '/globals')
    return json({
      Buffer: typeof globalThis.Buffer,
      require: typeof globalThis.require,
      setImmediate: typeof globalThis.setImmediate,
    })
  const first = path.split('/')[1]
  const [handlers, rest] = Object.hasOwn(prefixes, first)
    ? [prefixes[first], path.slice(first.length + 1)]
    : [live, path]
  const island = /^\/islands\/([^/]+)$/.exec(rest)
  try {
    if (island)
      return await handlers.island(request, {
        params: Promise.resolve({ name: decodeURIComponent(island[1]) }),
      })
    return await handlers.page(request, {
      params: Promise.resolve({ path: rest.split('/').filter(Boolean) }),
    })
  } catch (error) {
    return new Response(`caught ${error.name}: ${error.message}`, { status: 500 })
  }
}

globalThis.addEventListener('fetch', event => event.respondWith(dispatch(event.request)))
