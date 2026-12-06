// The Next.js adapter of Veneer. It uses only the Web Request and Response of route handlers,
// so it does not import `next`: https://nextjs.org/docs/app/api-reference/file-conventions/route
// It imports `@veneer-ts/ssr/fetch`, not the root entry, so a route handler can use the Edge
// runtime.
import { createVeneerHost, type HeaderSource, type VeneerHostOptions } from '@veneer-ts/ssr/fetch'

export type { VeneerHostOptions as VeneerOptions } from '@veneer-ts/ssr/fetch'

/** The options of one page. */
export interface RenderOptions {
  /** The status of the page. It replaces the status of the app, but not of a redirect. */
  status?: number
}

/** The options of one island. */
export interface IslandOptions {
  /**
   * The headers of the request: `request.headers` in a route handler, or `await headers()` of
   * `next/headers` in a Server Component. Only the forwarded headers go to the renderer.
   */
  headers?: HeaderSource
}

/** The props of a page: a JSON object. */
type Props = Record<string, unknown>

/** Veneer for the route handlers of a Next.js app. */
export interface NextVeneer {
  /**
   * Renders the page of the request with the Ember app: the HTML document with the status and
   * the headers of the result, or a redirect. When the renderer is not available, the response
   * is the page for the browser only. Each other error rejects the promise: Next.js then answers
   * 500.
   */
  render(request: Request, props?: Props, options?: RenderOptions): Promise<Response>
  /**
   * A route handler that renders the page of the request. `load` gets the arguments of the
   * route handler (the request, and the context with `params`) and gives the props:
   *
   * ```ts
   * // app/posts/[id]/route.ts
   * export const GET = veneer.page(async (request, { params }) => ({
   *   post: await loadPost((await params).id),
   * }))
   * ```
   */
  page<R extends Request = Request, C = unknown>(
    load?: (request: R, context: C) => Props | Promise<Props>,
  ): (request: R, context: C) => Promise<Response>
  /** The markup of one island, for a route handler or a Server Component of the host. */
  island(name: string, props?: Props, options?: IslandOptions): Promise<string>
}

/**
 * Veneer for Next.js:
 *
 * ```ts
 * // lib/veneer.ts
 * export const veneer = createVeneer({ render, renderIsland, assets: { scripts: ['/app.js'] } })
 * ```
 */
export function createVeneer(options: VeneerHostOptions): NextVeneer {
  const host = createVeneerHost(options)

  async function render(request: Request, props?: Props, render: RenderOptions = {}) {
    const { pathname, search } = new URL(request.url)
    const answer = await host.page({
      url: `${pathname}${search}`,
      headers: request.headers,
      props,
      status: render.status,
    })
    if (answer.redirect)
      return new Response(null, {
        status: answer.status,
        headers: { ...answer.headers, location: answer.location },
      })
    return new Response(answer.html, { status: answer.status, headers: answer.headers })
  }

  return {
    render,
    page: load => async (request, context) => render(request, await load?.(request, context)),
    island: (name, props, island = {}) =>
      host.island({ name, props, headers: island.headers ?? {} }),
  }
}
