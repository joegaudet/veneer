// The Fastify adapter of Veneer.
//
// - Plugins and encapsulation: https://fastify.dev/docs/latest/Reference/Plugins/
// - Decorators (`decorateReply`): https://fastify.dev/docs/latest/Reference/Decorators/
// - Reply (`code`, `headers`, `redirect(url, code)`, `send`, `log`):
//   https://fastify.dev/docs/latest/Reference/Reply/
import type { FastifyPluginAsync, FastifyReply } from 'fastify'
import { createVeneerHost, type VeneerHostOptions } from '@veneer-ts/ssr'

export type { VeneerHostOptions as VeneerOptions } from '@veneer-ts/ssr'

/** The options of one page. */
export interface RenderOptions {
  /** The status of the page. It replaces the status of the app, but not of a redirect. */
  status?: number
}

declare module 'fastify' {
  interface FastifyReply {
    /**
     * Renders the page of the request with the Ember app, and sends it: the HTML document with
     * the status and the headers of the result, or a redirect. Return it from the handler:
     * `return reply.veneer(props)`. When the renderer is not available, it sends the page for
     * the browser only. Each other error goes to the error handler of Fastify.
     */
    veneer(props?: Record<string, unknown>, options?: RenderOptions): Promise<FastifyReply>
    /** The markup of one island, for a template of the host (`reply.view()`). */
    veneerIsland(name: string, props?: Record<string, unknown>): Promise<string>
  }
}

/**
 * The Veneer plugin. It decorates the reply with `veneer()` and `veneerIsland()`:
 *
 * ```ts
 * await app.register(veneer, { render, renderIsland, assets: { scripts: ['/assets/app.js'] } })
 * app.get('/posts/:id', async (request, reply) => reply.veneer({ post: await loadPost(id) }))
 * ```
 *
 * The decorators apply to the app that registers the plugin, as with `fastify-plugin`. The
 * warning of a fallback goes to the logger of the request (`reply.log`), or to `logger`.
 */
export const veneer: FastifyPluginAsync<VeneerHostOptions> = async (app, options) => {
  const host = createVeneerHost(options)

  app.decorateReply(
    'veneer',
    async function (this: FastifyReply, props?: Record<string, unknown>, render?: RenderOptions) {
      const answer = await host.page({
        url: this.request.url,
        headers: this.request.headers,
        props,
        status: render?.status,
        logger: options.logger ?? this.log,
      })
      this.headers(answer.headers)
      if (answer.redirect) return this.redirect(answer.location, answer.status)
      return this.code(answer.status).send(answer.html)
    },
  )

  app.decorateReply(
    'veneerIsland',
    function (this: FastifyReply, name: string, props?: Record<string, unknown>) {
      return host.island({
        name,
        props,
        headers: this.request.headers,
        logger: options.logger ?? this.log,
      })
    },
  )
}

// The decorators apply to the app that registers the plugin, not to a new scope only. This is
// what `fastify-plugin` sets: https://github.com/fastify/fastify-plugin
Object.assign(veneer, {
  [Symbol.for('skip-override')]: true,
  [Symbol.for('fastify.display-name')]: '@veneer-ts/fastify',
})
