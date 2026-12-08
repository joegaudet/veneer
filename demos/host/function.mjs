// The Vercel function of the host (Node runtime, `launcherType: Nodejs`): a (req, res) handler.
// It reads its settings on the first request, so `serve.mjs` can set them after it knows its port.
//
//   DEMO_PARENT_ORIGIN   the sites that can frame the demos, separated by spaces
//   VENEER_SIDECAR_URL   the sidecar; the default is /api of this deployment (VERCEL_URL)
//   VENEER_SIDECAR_TOKEN the token of the sidecar, sent as a Bearer token
import { getRequestListener } from '@hono/node-server'
import { createHost } from './app.mjs'
import { publicUrl, sidecarSettings } from './settings.mjs'

export { createHost }

let listener
export default function handler(request, response) {
  listener ??= getRequestListener(
    createHost({
      // The explainers are at ember-workbench.dev/veneer/ and, for old links, ember-workbench.dev/veneer/.
      parentOrigin:
        process.env['DEMO_PARENT_ORIGIN'] ?? 'https://ember-workbench.dev https://joegaudet.com',
      ...sidecarSettings(process.env),
      token: process.env['VENEER_SIDECAR_TOKEN'],
    }).fetch,
  )
  request.url = publicUrl(request)
  return listener(request, response)
}
