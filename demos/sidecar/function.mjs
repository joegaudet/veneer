// The Vercel function of the render sidecar, at /api/render and /api/island. The handler of
// @veneer-ts/ssr serves /render and /island, so the function removes the /api prefix first.
import { createSidecarHandler } from '@veneer-ts/ssr'
import { render, renderIsland } from '../ssr-islands/render.mjs'

const sidecar = createSidecarHandler({ render, renderIsland, maxBodyBytes: 64_000 })

export default function handler(request, response) {
  request.url = (request.url ?? '/').replace(/^\/api(?=\/)/, '')
  return sidecar(request, response)
}
