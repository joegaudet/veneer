// The Vercel function of the host (Node runtime, `launcherType: Nodejs`): a (req, res) handler.
// It reads its settings on the first request, so `serve.mjs` can set them after it knows its port.
//
//   DEMO_PARENT_ORIGIN   the site that frames the demos, such as https://joegaudet.com
//   VENEER_SIDECAR_URL   the sidecar; the default is /api of the production URL of the project
//   VENEER_SIDECAR_TOKEN the token of the sidecar, sent as a Bearer token
import { getRequestListener } from '@hono/node-server'
import { createHost } from './app.mjs'

export { createHost }

let listener
export default function handler(request, response) {
  listener ??= getRequestListener(
    createHost({
      parentOrigin: process.env['DEMO_PARENT_ORIGIN'] ?? 'https://joegaudet.com',
      sidecarUrl:
        process.env['VENEER_SIDECAR_URL'] ??
        `https://${process.env['VERCEL_PROJECT_PRODUCTION_URL']}/api`,
      token: process.env['VENEER_SIDECAR_TOKEN'],
    }).fetch,
  )
  return listener(request, response)
}
