// The Hono adapter on Node, Bun, Deno, workerd (with Miniflare) and the Vercel Edge runtime
// (`edge-runtime`). Run it with `pnpm test:edge`, after `pnpm build`. Each runtime is an
// exact devDependency of the root package.json. When a runtime is missing, its tests fail.
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'
import {
  bunBinary,
  denoBinary,
  pinned,
  runtimeSuite,
  startEdgeRuntime,
  startProcess,
  startWorkerd,
} from '../../../ssr/tests/runtimes/harness.mjs'

const here = name => fileURLToPath(new URL(name, import.meta.url))

runtimeSuite('Hono', {
  Node: {
    label: `node ${process.versions.node}`,
    start: env => startProcess(process.execPath, [here('serve-node.mjs')], env),
  },
  Bun: {
    label: `bun ${pinned('bun')}`,
    start: env => startProcess(bunBinary(), [here('serve-bun.mjs')], env),
  },
  Deno: {
    label: `deno ${pinned('deno')}`,
    // The least permissions: the network of the sidecars, and the four variables.
    start: env =>
      startProcess(
        denoBinary(),
        [
          'run',
          '--no-lock',
          '--allow-net=127.0.0.1',
          '--allow-env=VENEER_URL,VENEER_DOWN_URL,VENEER_TOKEN_URL,VENEER_TOKEN',
          here('serve-deno.mjs'),
        ],
        env,
      ),
  },
  'workerd (Miniflare)': {
    label: 'Cloudflare-Workers',
    noNodeGlobals: true,
    start: env => startWorkerd(here('worker.mjs'), env),
  },
  'edge-runtime': {
    label: 'edge-runtime',
    noNodeGlobals: true,
    start: env => startEdgeRuntime(here('edge.mjs'), env),
  },
})
