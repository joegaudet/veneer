// The props and the options of the runtime tests (`pnpm test:edge`). The apps in the runtimes
// and the Node harness (`harness.mjs`) import this module, so it imports nothing.

/** The props of each page. */
export const PAGE_PROPS = { post: { title: 'From the runtime', tags: ['edge', 'web'] } }

/** The props of each island. */
export const ISLAND_PROPS = { post: { title: 'Card & co', tags: ['x'] } }

/** The options of the page document. */
export const OPTIONS = {
  lang: 'en',
  assets: { styles: ['/assets/app.css'], scripts: ['/assets/app.js'] },
}

/** The `accept-language` header of each request: the renderer must get it. */
export const ACCEPT_LANGUAGE = 'fr-CA, fr;q=0.9'

/** The headers of each request to the app in the runtime. Only `accept-language` is forwarded. */
export const REQUEST_HEADERS = {
  'accept-language': ACCEPT_LANGUAGE,
  cookie: 'session=secret',
  'x-private': 'do not forward',
}

/**
 * A token that the sidecar of the token tests does not have. The routes of `/token-wrong` send it.
 * The real token comes to the app in the env var `VENEER_TOKEN`, as a secret does.
 */
export const WRONG_TOKEN = 'a-wrong-runtime-token-0123456789abcdef'
