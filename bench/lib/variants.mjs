// The four variants and the three pages of the benchmark.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { BENCH, freePort, startProcess } from './processes.mjs'

const require = createRequire(join(BENCH, 'package.json'))

/** The `veneer-sidecar` CLI: the `bin` of @veneer-ts/ssr. */
function sidecarCli() {
  const manifest = require.resolve('@veneer-ts/ssr/package.json')
  const { bin } = JSON.parse(readFileSync(manifest, 'utf8'))
  return join(dirname(manifest), bin['veneer-sidecar'])
}

export const PAGES = {
  about: { path: '/about', label: '/about (static)' },
  posts: { path: '/posts', label: '/posts (100 rows)' },
  post: { path: '/posts/42', label: '/posts/:id (detail)' },
}

/**
 * Each variant starts its processes at the same time, and gives the port that gets the
 * requests and the time just before the first process started (`startedAt`, for the cold start).
 */
export const VARIANTS = {
  fastboot: {
    label: 'FastBoot',
    async start() {
      const port = await freePort()
      return {
        port,
        startedAt: performance.now(),
        processes: [
          startProcess({
            name: 'fastboot',
            script: 'servers/fastboot.mjs',
            env: { PORT: String(port) },
          }),
        ],
      }
    },
  },
  veneer: {
    label: 'Veneer (in the process)',
    async start() {
      const port = await freePort()
      return {
        port,
        startedAt: performance.now(),
        processes: [
          startProcess({
            name: 'veneer',
            script: 'servers/veneer.mjs',
            env: { PORT: String(port) },
          }),
        ],
      }
    },
  },
  'veneer-sidecar': {
    label: 'Veneer (sidecar)',
    async start() {
      const port = await freePort()
      const sidecarPort = await freePort()
      return {
        port,
        startedAt: performance.now(),
        processes: [
          startProcess({
            name: 'veneer-sidecar',
            script: sidecarCli(),
            args: ['veneer/dist/ssr.js', '--port', String(sidecarPort), '--host', '127.0.0.1'],
          }),
          startProcess({
            name: 'host',
            script: 'servers/veneer-sidecar-host.mjs',
            env: { PORT: String(port), VENEER_URL: `http://127.0.0.1:${sidecarPort}` },
          }),
        ],
      }
    },
  },
  react: {
    label: 'React (renderToString)',
    async start() {
      const port = await freePort()
      return {
        port,
        startedAt: performance.now(),
        processes: [
          startProcess({ name: 'react', script: 'servers/react.mjs', env: { PORT: String(port) } }),
        ],
      }
    },
  },
}
