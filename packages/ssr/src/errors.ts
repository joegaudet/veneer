/**
 * The renderer cannot render now: the connection to the sidecar failed, the time limit went by,
 * the sidecar answered 5xx, or its answer does not keep the contract. A host adapter then sends
 * the page for the browser only (the fallback). This is `Veneer::Unavailable` of Rails and
 * `Unavailable` of Django. A `Render` of your own can throw it to ask for the fallback.
 */
export class RendererUnavailableError extends Error {
  override name = 'RendererUnavailableError'
}

/**
 * The sidecar refused the request with a 4xx status, for example 400 for a URL that is not a
 * path on this site, or 404 for an unknown island. The message is the message of the sidecar.
 * This is an error of the host, so there is no fallback. This is `Veneer::RenderError` of Rails
 * and `RenderError` of Django.
 *
 * The status of the sidecar is `sidecarStatus`, not `status`: an Express or Fastify error
 * handler sends the `status` of an error to the browser, and the browser must get 500.
 */
export class RenderRefusedError extends Error {
  override name = 'RenderRefusedError'
  /** The HTTP status of the answer of the sidecar, for example 400. */
  readonly sidecarStatus: number
  constructor(message: string, sidecarStatus: number) {
    super(message)
    this.sidecarStatus = sidecarStatus
  }
}

/**
 * True for a `RendererUnavailableError`. It reads the name, not the class: a Vite SSR bundle can
 * have its own copy of the class.
 */
export const isRendererUnavailable = (error: unknown): error is Error =>
  error instanceof Error && error.name === 'RendererUnavailableError'

/** The renderer sent a redirect to a location that is not a path on this site. */
export class UnsafeRedirectError extends Error {
  override name = 'UnsafeRedirectError'
}
