// The Hono app on Bun, with `Bun.serve`: https://bun.sh/docs/api/http
import { createApp } from './app.mjs'

const { Bun, process } = globalThis
const app = createApp({
  runtime: `bun ${Bun.version}`,
  url: process.env['VENEER_URL'],
  downUrl: process.env['VENEER_DOWN_URL'],
  tokenUrl: process.env['VENEER_TOKEN_URL'],
  token: process.env['VENEER_TOKEN'],
})
const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: app.fetch })
process.stdout.write(`listening on http://127.0.0.1:${server.port}\n`)
