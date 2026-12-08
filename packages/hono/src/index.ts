// The Hono adapter of Veneer. It uses the Web Request and Response of Hono only, and no Node
// API: https://hono.dev/docs/api/context (`c.req.raw`, `c.newResponse`). It imports
// `@veneer-ts/ssr/fetch`, not the root entry, so it loads in Deno, Workers and the Edge runtime.
import type { Context } from 'hono'
import {
  createFunctionHandler,
  createVeneerHost,
  type VeneerFunctionOptions,
  type VeneerHostOptions,
} from '@veneer-ts/ssr/fetch'

/** The options of `createVeneer`: the pages, and the server functions. */
export interface VeneerOptions extends VeneerHostOptions, VeneerFunctionOptions<Context> {}

/** The options of one page. */
export interface RenderOptions {
  /** The status of the page. It replaces the status of the app, but not of a redirect. */
  status?: number
}

/** Veneer for the handlers of a Hono app. */
export interface HonoVeneer {
  /**
   * Renders the page of the request with the Ember app: the HTML document with the status and
   * the headers of the result, or a redirect. Return the response from the handler. The headers
   * that the handler set with `c.header()` stay. When the renderer is not available, the
   * response is the page for the browser only. Each other error goes to `app.onError()`.
   */
  render(c: Context, props?: Record<string, unknown>, options?: RenderOptions): Promise<Response>
  /** The markup of one island, for a page of the host (`raw()` of `hono/html`). */
  island(c: Context, name: string, props?: Record<string, unknown>): Promise<string>
  /**
   * The handler of the server functions. Mount it with the param `name`:
   * `app.post('/_veneer/fn/:name', veneer.functions)`. It reads the body of `c.req.raw` with its
   * 64 KB limit, so no middleware must read the body first.
   */
  functions(c: Context): Promise<Response>
}

/**
 * Veneer for Hono:
 *
 * ```ts
 * const veneer = createVeneer({ render, renderIsland, assets: { scripts: ['/assets/app.js'] } })
 * app.get('/posts/:id', async c => veneer.render(c, { post: await loadPost(c.req.param('id')) }))
 * ```
 */
export function createVeneer(options: VeneerOptions): HonoVeneer {
  const host = createVeneerHost(options)
  const { functions, allowedOrigins, logger, context } = options
  const handler = functions && createFunctionHandler({ functions, allowedOrigins, logger })
  return {
    async render(c, props, render = {}) {
      const { pathname, search, protocol } = new URL(c.req.url)
      const answer = await host.page({
        url: `${pathname}${search}`,
        headers: c.req.raw.headers,
        // The scheme picks the name of the form cookie.
        secure: protocol === 'https:',
        props,
        status: render.status,
      })
      const headers = answer.redirect
        ? { ...answer.headers, location: answer.location }
        : answer.headers
      // `c.newResponse()` takes a Response as its init: it copies the status and the headers of
      // the init into the headers of `c.header()` (`ResponseOrInit` in hono/dist/types/context.d.ts).
      return c.newResponse(
        answer.redirect ? null : answer.html,
        new Response(null, { status: answer.status, headers }),
      )
    },
    island: (c, name, props) => host.island({ name, props, headers: c.req.raw.headers }),
    async functions(c) {
      if (!handler) throw new Error('veneer.functions: give the functions option to createVeneer')
      return handler(c.req.raw, c.req.param('name') ?? '', context && (() => context(c)))
    },
  }
}
