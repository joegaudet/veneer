// `@veneer-ts/ssr/fetch`: the parts of Veneer for a host that uses only Web APIs (`fetch`,
// `Request`, `Response`, `Headers`). It does not import a Node built-in, directly or through a
// different module. So it loads in Node, Bun, Deno, Cloudflare Workers and the Vercel Edge
// runtime. `tests/fetch-entry.test.ts` bundles it with esbuild for the `neutral` platform, and
// checks this rule.
//
// The root entry, `@veneer-ts/ssr`, has each export of this module, and `createSidecar` (the
// sidecar server, which imports `node:http`).
export type {
  FormState,
  FunctionCall,
  FunctionError,
  FunctionErrorKind,
  FunctionManifest,
  FunctionObjectSchema,
  FunctionResult,
  FunctionSchema,
  IslandRequest,
  IslandResult,
  Render,
  RenderIsland,
  RenderRequest,
  ManifestFunction,
  RenderResult,
  VeneerState,
} from './contract.js'
export {
  camelToKebab,
  checkFunctionArgs,
  FORM_CONTENT_TYPE,
  FORM_COOKIE,
  FORM_COOKIE_DELETE,
  FORM_COOKIE_DELETE_SECURE,
  FORM_COOKIE_SECURE,
  formArgs,
  formCookie,
  formValues,
  FUNCTION_PREFIX,
  FunctionCallError,
  FunctionResultError,
  functionResultJson,
  isFunctionName,
  kebabToCamel,
  kebabToSnake,
  ManifestError,
  manifestJson,
  MAX_FUNCTION_BODY_BYTES,
  MAX_FORM_COOKIE_JSON_BYTES,
  MAX_FUNCTION_DEPTH,
  parseFormBody,
  parseFormState,
  parseFunctionBody,
  parseFunctionCall,
  parseManifest,
  readFormCookie,
  renameKeys,
  returnPath,
  shapeResult,
  snakeToKebab,
  type FormFields,
} from './functions.js'
export {
  createFunctionHandler,
  functionManifest,
  isServerFunction,
  serverFunction,
  type FunctionHandler,
  type FunctionHandlerOptions,
  type FunctionTools,
  type ServerFunction,
  type StandardJSONSchema,
  type VeneerFunctionOptions,
} from './server-function.js'
export { islandMarkup, IslandNotFoundError, ISLAND_NAME, type IslandMarkupParts } from './island.js'
export { parseIslandRequest, parseRenderRequest, RenderRequestError } from './parse.js'
export { PROPS_MEDIA_TYPE, propsAnswer, stateScript, STATE_ID, wantsProps } from './state.js'
export {
  createSidecarClient,
  DEFAULT_SIDECAR_URL,
  type SidecarClient,
  type SidecarClientOptions,
} from './client.js'
export type { Telemetry, TelemetrySpan } from './telemetry.js'
export {
  isRendererUnavailable,
  RendererUnavailableError,
  RenderRefusedError,
  UnsafeRedirectError,
} from './errors.js'
export {
  DEFAULT_FORWARD_HEADERS,
  forwardedHeaders,
  type HeaderGetter,
  type HeaderSource,
} from './headers.js'
export {
  createVeneerHost,
  type IslandCall,
  type PageAnswer,
  type PageRequest,
  type VeneerHost,
  type VeneerHostOptions,
  type VeneerLogger,
} from './host.js'
export {
  fallbackPageHtml,
  pageHtml,
  type PageAssets,
  type PageHtmlOptions,
  type PageParts,
} from './page.js'
