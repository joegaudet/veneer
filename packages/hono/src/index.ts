// The Hono adapter of Veneer. It uses the Web Request and Response of Hono only, and no Node
// API: https://hono.dev/docs/api/context (`c.req.raw`, `c.newResponse`). It imports
// `@veneer-ts/ssr/fetch`, not the root entry, so it loads in Deno, Workers and the Edge runtime.
import type { Context } from 'hono'
import { createVeneerHost, type VeneerHostOptions } from '@veneer-ts/ssr/fetch'

export type { VeneerHostOptions as VeneerOptions } from '@veneer-ts/ssr/fetch'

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
}

/**
 * Veneer for Hono:
 *
 * ```ts
 * const veneer = createVeneer({ render, renderIsland, assets: { scripts: ['/assets/app.js'] } })
 * app.get('/posts/:id', async c => veneer.render(c, { post: await loadPost(c.req.param('id')) }))
 * ```
 */
export function createVeneer(options: VeneerHostOptions): HonoVeneer {
  const host = createVeneerHost(options)
  return {
    async render(c, props, render = {}) {
      const { pathname, search } = new URL(c.req.url)
      const answer = await host.page({
        url: `${pathname}${search}`,
        headers: c.req.raw.headers,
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
  }
}
