// The Hono app on Deno, with `Deno.serve`: https://docs.deno.com/api/deno/~/Deno.serve
// Deno loads `hono` and `@veneer-ts/ssr/fetch` from node_modules (the package.json of the
// package): https://docs.deno.com/runtime/fundamentals/node/
import { createApp } from './app.mjs'

const { Deno, console } = globalThis
const app = createApp({
  runtime: `deno ${Deno.version.deno}`,
  url: Deno.env.get('VENEER_URL'),
  downUrl: Deno.env.get('VENEER_DOWN_URL'),
  tokenUrl: Deno.env.get('VENEER_TOKEN_URL'),
  token: Deno.env.get('VENEER_TOKEN'),
})
Deno.serve(
  {
    port: 0,
    hostname: '127.0.0.1',
    onListen: ({ port }) => console.log(`listening on http://127.0.0.1:${port}`),
  },
  app.fetch,
)
