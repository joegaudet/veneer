// The Hono app in the Vercel Edge runtime (`edge-runtime`), as a service worker script. The
// runtime sets the global `EdgeRuntime` to `edge-runtime`. The URLs of the sidecar come from
// `process.env`, as in a Vercel Edge Function.
import { createApp } from './app.mjs'

const app = createApp({
  runtime: globalThis.EdgeRuntime,
  url: globalThis.process.env.VENEER_URL,
  downUrl: globalThis.process.env.VENEER_DOWN_URL,
  tokenUrl: globalThis.process.env.VENEER_TOKEN_URL,
  token: globalThis.process.env.VENEER_TOKEN,
})
globalThis.addEventListener('fetch', event => event.respondWith(app.fetch(event.request)))
