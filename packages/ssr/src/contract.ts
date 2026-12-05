/**
 * The render contract of Veneer. The host (Rails, Django or Node) sends a `RenderRequest` to
 * the renderer, and the renderer answers with a `RenderResult`. Each host adapter is a thin
 * layer around this contract.
 */

/** A request to render one page of the app on the server. */
export interface RenderRequest {
  /** The path and the query of the page, for example `/posts/1?tab=comments`. */
  url: string
  /** The request headers that the app can read. Each name is in lower case. */
  headers: Record<string, string>
  /** The data that the host loaded for the page. The app reads it and does not fetch it. */
  props: Record<string, unknown>
}

/** The rendered page. */
export interface RenderResult {
  /** The HTTP status of the page, for example 404 when no route matches. */
  status: number
  /** The HTML for the `<head>`: the title and the meta tags. */
  head: string
  /** The HTML of the app, for the `<body>`. */
  body: string
  /** The state that the client reads when it boots. It must be JSON. */
  state: Record<string, unknown>
}

/** Renders one page. A renderer makes a new app instance for each request. */
export type Render = (request: RenderRequest) => Promise<RenderResult>
