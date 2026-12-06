// The route handlers of `@veneer-ts/next` in the Vercel Edge runtime (`edge-runtime`), the VM
// that `next dev` and `next start` use for the Edge runtime. Run it with `pnpm test:edge`, after
// `pnpm build`. It does not run `next build`.
import { fileURLToPath, URL } from 'node:url'
import { runtimeSuite, startEdgeRuntime } from '../../../ssr/tests/runtimes/harness.mjs'

const here = name => fileURLToPath(new URL(name, import.meta.url))

runtimeSuite('Next.js', {
  'edge-runtime': {
    label: 'edge-runtime',
    noNodeGlobals: true,
    // The edge compiler of Next.js replaces `process.env.NEXT_RUNTIME` with "edge"
    // (`next/dist/build/define-env.js`). `NextRequest` reads it.
    start: env => startEdgeRuntime(here('edge.mjs'), env, { 'process.env.NEXT_RUNTIME': '"edge"' }),
  },
})
