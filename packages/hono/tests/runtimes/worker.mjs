// The Hono app as a Cloudflare Worker (ES module syntax), for workerd. The URLs of the sidecar
// are bindings in `env`: https://developers.cloudflare.com/workers/runtime-apis/handlers/fetch/
// `navigator.userAgent` is `Cloudflare-Workers`:
// https://developers.cloudflare.com/workers/runtime-apis/web-standards/#navigatoruseragent
import { createApp } from './app.mjs'

let app

export default {
  fetch(request, env, context) {
    app ??= createApp({
      runtime: globalThis.navigator.userAgent,
      url: env.VENEER_URL,
      downUrl: env.VENEER_DOWN_URL,
      tokenUrl: env.VENEER_TOKEN_URL,
      // In production, the token is a secret of the Worker: `wrangler secret put VENEER_TOKEN`.
      token: env.VENEER_TOKEN,
    })
    return app.fetch(request, env, context)
  },
}
