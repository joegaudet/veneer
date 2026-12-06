// The Vercel function of the render sidecar, at /api/render and /api/island. The handler of
// @veneer-ts/ssr serves /render and /island, so the function removes the /api prefix first.
import { createSidecarHandler } from '@veneer-ts/ssr'
import { createIslandRenderer } from '@veneer-ts/ssr/ember'
import { PostLikes } from '../ssr-islands/islands.mjs'
import { render } from '../ssr-islands/render.mjs'
import { SyntaxDemo } from '../template-syntax/demo.mjs'

// The islands of each demo.
const renderIsland = createIslandRenderer({ islands: { PostLikes, SyntaxDemo } })

const sidecar = createSidecarHandler({ render, renderIsland, maxBodyBytes: 64_000 })

export default function handler(request, response) {
  request.url = (request.url ?? '/').replace(/^\/api(?=\/)/, '')
  return sidecar(request, response)
}
