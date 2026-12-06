// The Vercel function of the context sidecar, at /api/context/render and /api/context/island. The
// build bundles it with the patched @veneer-ts/ember-source, which has createContext. It needs
// the same token as the other sidecar (VENEER_SIDECAR_TOKEN).
import { createSidecarHandler } from '@veneer-ts/ssr'
import { render, renderIsland } from '../args-context/render.mjs'

let sidecar
export default function handler(request, response) {
  request.url = (request.url ?? '/').replace(/^\/api\/context(?=\/)/, '')
  const token = process.env['VENEER_SIDECAR_TOKEN']
  if (!token && request.url !== '/health') {
    console.error('veneer-demos: VENEER_SIDECAR_TOKEN is not set')
    response.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
    return response.end('{"error":"the sidecar has no token"}')
  }
  sidecar ??= createSidecarHandler({ render, renderIsland, maxBodyBytes: 64_000, token })
  return sidecar(request, response)
}
