// The Hono app on Node, with @hono/node-server: https://hono.dev/docs/getting-started/nodejs
import process from 'node:process'
import { serve } from '@hono/node-server'
import { createApp } from './app.mjs'

const app = createApp({
  runtime: `node ${process.versions.node}`,
  url: process.env['VENEER_URL'],
  downUrl: process.env['VENEER_DOWN_URL'],
  tokenUrl: process.env['VENEER_TOKEN_URL'],
  token: process.env['VENEER_TOKEN'],
})
serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, info =>
  process.stdout.write(`listening on http://127.0.0.1:${info.port}\n`),
)
