// The Hono app of the runtime tests (`pnpm test:edge`). Each entry of a runtime makes it with the
// URLs of the sidecar. It imports the build of `@veneer-ts/hono` and `@veneer-ts/ssr/fetch`, as an
// app does. The routes are in `packages/ssr/tests/runtimes/harness.mjs`.
import { Hono } from 'hono'
import { createSidecarClient } from '@veneer-ts/ssr/fetch'
import { createVeneer } from '../../dist/index.js'
import {
  ISLAND_PROPS,
  OPTIONS,
  PAGE_PROPS,
  WRONG_TOKEN,
} from '../../../ssr/tests/runtimes/fixtures.mjs'

/** The type of three Node globals. A runtime with no Node API has none of them. */
export const nodeGlobals = () => ({
  Buffer: typeof globalThis.Buffer,
  require: typeof globalThis.require,
  setImmediate: typeof globalThis.setImmediate,
})

/**
 * `runtime` is the name and the version of the runtime. `url`, `downUrl` and `tokenUrl` are
 * sidecar URLs. The sidecar of `tokenUrl` needs `token`.
 */
export function createApp({ runtime, url, downUrl, tokenUrl, token }) {
  const warnings = []
  const logger = { warn: message => void warnings.push(message) }
  const veneer = (sidecar, token) => {
    const { render, renderIsland } = createSidecarClient({ url: sidecar, token })
    return createVeneer({ render, renderIsland, ...OPTIONS, logger })
  }

  const app = new Hono()
  app.get('/runtime', c => c.text(runtime))
  app.get('/warnings', c => c.json(warnings))
  app.get('/globals', c => c.json(nodeGlobals()))
  // The routes of `/down` and `/token...` come first: `/*` also matches them.
  for (const [prefix, host] of [
    ['/down', veneer(downUrl)],
    ['/token', veneer(tokenUrl, token)],
    ['/token-none', veneer(tokenUrl)],
    ['/token-wrong', veneer(tokenUrl, WRONG_TOKEN)],
    ['', veneer(url)],
  ]) {
    app.get(`${prefix}/islands/:name`, async c =>
      c.html(`<section>${await host.island(c, c.req.param('name'), ISLAND_PROPS)}</section>`),
    )
    app.get(`${prefix}/*`, c => host.render(c, PAGE_PROPS))
  }
  app.onError((error, c) => c.text(`caught ${error.name}: ${error.message}`, 500))
  return app
}
