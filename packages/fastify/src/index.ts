// The Fastify adapter of Veneer.
//
// - Plugins and encapsulation: https://fastify.dev/docs/latest/Reference/Plugins/
// - Decorators (`decorateReply`): https://fastify.dev/docs/latest/Reference/Decorators/
// - Reply (`code`, `headers`, `redirect(url, code)`, `send`, `log`):
//   https://fastify.dev/docs/latest/Reference/Reply/
// - Hooks (`onRequest`, a reply from a hook): https://fastify.dev/docs/latest/Reference/Hooks/
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'
import {
  createFunctionHandler,
  createVeneerHost,
  FUNCTION_PREFIX,
  nodeFunctionRequest,
  type VeneerFunctionOptions,
  type VeneerHostOptions,
} from '@veneer-ts/ssr'

/** The options of the plugin: the pages, and the server functions. */
export interface VeneerOptions extends VeneerHostOptions, VeneerFunctionOptions<FastifyRequest> {}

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
export const veneer: FastifyPluginAsync<VeneerOptions> = async (app, options) => {
  const host = createVeneerHost(options)
  if (options.functions) await app.register(functionRoute(options))

  app.decorateReply(
    'veneer',
    async function (this: FastifyReply, props?: Record<string, unknown>, render?: RenderOptions) {
      const answer = await host.page({
        url: this.request.url,
        headers: this.request.headers,
        // The scheme picks the name of the form cookie. Behind a TLS proxy, set `trustProxy`.
        secure: this.request.protocol === 'https',
        props,
        status: render?.status,
        logger: options.logger ?? this.log,
      })
      this.headers(answer.headers)
      if (answer.redirect) return this.redirect(answer.location, answer.status)
      // A Buffer keeps the Content-Type as it is: with a string, a JSON type gets `charset=utf-8`
      // (https://github.com/fastify/fastify/blob/v5.12.8/lib/reply.js, `Reply.prototype.send`).
      return this.code(answer.status).send(Buffer.from(answer.html))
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

/**
 * The route `POST /_veneer/fn/:name`, in a scope of its own. An `onRequest` hook of the scope
 * answers each call, before Fastify parses the content type or reads the body: Fastify does not
 * refuse a content type or a size first (that would come before the Origin check), and the
 * handler reads the body with its own limit. The parsers of the app do not change. Replying from
 * a hook: https://github.com/fastify/fastify/blob/main/docs/Reference/Hooks.md
 */
function functionRoute(options: VeneerOptions): FastifyPluginAsync {
  const { functions = {}, allowedOrigins, logger, context } = options
  const handler = createFunctionHandler({ functions, allowedOrigins, logger })
  return async scope => {
    scope.addHook('onRequest', async (request, reply) => {
      const { name } = request.params as { name: string }
      const url = `${request.protocol}://${request.host}${request.url}`
      const response = await handler(
        nodeFunctionRequest(request.raw, url, request.raw),
        name,
        context && (() => context(request)),
      )
      // A body that the handler did not read to the end: close the connection, as Fastify does
      // for an error of a parser.
      if (!request.raw.complete) reply.header('connection', 'close')
      return reply
        .code(response.status)
        .headers(Object.fromEntries(response.headers))
        .send(await response.text())
    })
    // The hook answers each request of the route, so this handler never runs.
    scope.post(`${FUNCTION_PREFIX}:name`, async (_request, reply) => reply)
  }
}

// The decorators apply to the app that registers the plugin, not to a new scope only. This is
// what `fastify-plugin` sets: https://github.com/fastify/fastify-plugin
Object.assign(veneer, {
  [Symbol.for('skip-override')]: true,
  [Symbol.for('fastify.display-name')]: '@veneer-ts/fastify',
})
