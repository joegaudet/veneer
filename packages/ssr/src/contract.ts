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
  /**
   * The CSRF field of the host (Rails, Django, Laravel), when it has one: the native field name
   * (`authenticity_token`, `csrfmiddlewaretoken`, `_token`) and the token of the session. A
   * server form writes it as a hidden field.
   */
  csrf?: { field: string; token: string }
  /**
   * The state of the last form post that failed, from the form cookie (`__Host-veneer-form` on
   * HTTPS).
   */
  form?: FormState
}

/**
 * The state of a form post that failed (422 or 500). The host keeps it in the form cookie
 * (`veneer-form`, or `__Host-veneer-form` on HTTPS) for the next render, so the page can show the
 * errors and the values with no JavaScript.
 */
export interface FormState {
  /** The name of the function, in kebab case. */
  name: string
  error: FunctionError
  /**
   * The text of each field of the form, by the name of the field, less the `_veneer_` fields and
   * the CSRF field. A list of the args schema has a list of texts.
   */
  values?: Record<string, string | string[]>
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
  /**
   * The CSRF token of the host (Rails, Django, Laravel), when it has one. The client sends it in
   * the `X-CSRF-Token` header of each server function call.
   */
  csrf?: string
  /**
   * The native name of the CSRF field of the host, next to `csrf`: `authenticity_token` (Rails),
   * `csrfmiddlewaretoken` (Django) or `_token` (Laravel). A server form writes the hidden field.
   */
  csrfField?: string
  /** The state of the last form post that failed, as the render request has it. */
  form?: FormState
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

/**
 * A call to a server function. The browser sends `POST /_veneer/fn/<name>` with the body
 * `{"args": …}`. The host adapter makes this value from the path, the body and the headers.
 * `parseFunctionCall` is the trust boundary.
 */
export interface FunctionCall {
  /** The name of the function, in kebab case, for example `create-comment`. */
  name: string
  /** The args. Each key is in kebab case, as the manifest declares it. */
  args: Record<string, unknown>
  /** The request headers, with each name in lower case. */
  headers: Record<string, string>
}

/**
 * The kind of a refused or failed call, and its HTTP status:
 * `invalid` (400, 413, 415 or 422), `forbidden` (403), `not-found` (404) and `failed` (500).
 */
export type FunctionErrorKind = 'invalid' | 'forbidden' | 'not-found' | 'failed'

/** The error of a refused or failed call. It has no detail from the server. */
export interface FunctionError {
  kind: FunctionErrorKind
  /**
   * For 422 only: the messages for each field that the schema refuses. The key is the path of
   * the field (`author.name`, `tags.0`).
   */
  fields?: Record<string, string[]>
}

/** The answer to a call. `functionResultJson` writes the bytes of the contract. */
export type FunctionResult =
  { ok: true; value: unknown; refresh: boolean } | { ok: false; error: FunctionError }

/** A type name of the schema subset, or the name and `null` for a value that can be null. */
type Nullable<Name extends string> = Name | [Name, 'null']

/**
 * The subset of JSON Schema that the manifest permits. A host command fails on a schema outside
 * it, so the TS types agree with what each host accepts.
 */
export type FunctionSchema =
  | { type: Nullable<'string'>; minLength?: number; maxLength?: number }
  | { type: Nullable<'integer'> | Nullable<'number'>; minimum?: number; maximum?: number }
  | { type: Nullable<'boolean'> | 'null' }
  | { type: Nullable<'array'>; items: FunctionSchema; minItems?: number; maxItems?: number }
  | FunctionObjectSchema
  | { enum: (string | number)[] }

/** An object schema. Each key is in kebab case. An object has no key that it does not declare. */
export interface FunctionObjectSchema {
  type: Nullable<'object'>
  properties: Record<string, FunctionSchema>
  required: string[]
  additionalProperties: false
}

/** One function of a manifest. */
export interface ManifestFunction {
  /** The name in kebab case. */
  name: string
  /** `host`: the host runs it in its own language. `js`: the sidecar runs it (step 5). */
  runtime: 'host' | 'js'
  /** The args: an object schema that cannot be null. */
  args: FunctionObjectSchema & { type: 'object' }
  result: FunctionSchema
}

/**
 * The list of the functions of a host. A command of the host writes it to a file
 * (`manifestJson`), and `veneer functions` writes the typed module from it. No route serves it.
 */
export interface FunctionManifest {
  version: 1
  functions: ManifestFunction[]
}
