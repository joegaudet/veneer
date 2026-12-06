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
  /**
   * The headers that the host adds to its response, in lower case. A redirect sets `location`.
   */
  headers: Record<string, string>
  /**
   * The state that the client reads when it boots, as JSON. The host writes it into the page in
   * a `<script type="application/json" id="veneer-state">` tag: `stateScript()` makes the tag.
   */
  state: VeneerState
}

/** The state of a rendered page. The `veneer` service of the app reads it in the browser. */
export interface VeneerState {
  /** The URL that the server rendered, after redirects. */
  url: string
  /** The props of the request. The browser app reads them, so it does not fetch the data again. */
  props: Record<string, unknown>
}

/** Renders one page. A renderer makes a new app instance for each request. */
export type Render = (request: RenderRequest) => Promise<RenderResult>

/**
 * A request to render one island: one component of the app in a page that the host renders.
 * The host sends it to `POST /island` of the sidecar.
 */
export interface IslandRequest {
  /** The name of the island, for example `PostCard`. It matches `ISLAND_NAME`. */
  name: string
  /** The props of the island. The component gets them as its args. */
  props: Record<string, unknown>
  /** The request headers that the host forwards. Each name is in lower case. */
  headers: Record<string, string>
}

/** The rendered island. */
export interface IslandResult {
  /** 200. */
  status: number
  /** The full markup of the island (`islandMarkup()`), with the server HTML in its root. */
  html: string
}

/**
 * Renders one island. It throws `IslandNotFoundError` for a name that it does not have: the
 * sidecar then answers 404.
 */
export type RenderIsland = (request: IslandRequest) => Promise<IslandResult>
