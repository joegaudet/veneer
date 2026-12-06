// The tiny host app of `app.ts` as a module for the `veneer-sidecar` CLI. Node strips the types
// of `app.ts` when it loads it. The runtime tests of `@veneer-ts/hono` and `@veneer-ts/next`
// start the CLI with this module: `node dist/cli.js tests/host/sidecar.mjs --port 0`.
import { createEmberRenderer, createIslandRenderer } from '../../dist/ember.js'
import { createHostApp, PostCard } from './app.ts'

export const render = createEmberRenderer({ app: createHostApp })
export const renderIsland = createIslandRenderer({ islands: { PostCard }, app: createHostApp })
