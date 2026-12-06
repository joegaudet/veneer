// node experiments/sidecar-pool.mjs
//
// Measures the Veneer sidecar variant with 1, 2 and 4 sidecar processes (sidecar-cluster.mjs),
// with the same host and load client as run.mjs: a warm-up, then 10 s at concurrency 10.
import { load } from '../lib/client.mjs'
import { freePort, startProcess } from '../lib/processes.mjs'

const PAGES = ['/posts', '/posts/42']
const rows = []
for (const workers of [1, 2, 4]) {
  const sidecarPort = await freePort()
  const port = await freePort()
  const sidecar = startProcess({
    name: 'sidecar',
    script: 'experiments/sidecar-cluster.mjs',
    env: { PORT: String(sidecarPort), WORKERS: String(workers) },
  })
  await sidecar.ready
  const host = startProcess({
    name: 'host',
    script: 'servers/veneer-sidecar-host.mjs',
    env: { PORT: String(port), VENEER_URL: `http://127.0.0.1:${sidecarPort}` },
  })
  await host.ready
  for (const path of PAGES) {
    await load({ port, path, concurrency: 10, durationMs: 3000 })
    const result = await load({ port, path, concurrency: 10, durationMs: 10_000 })
    const mean = result.latencies.reduce((a, b) => a + b, 0) / result.latencies.length
    rows.push({
      workers,
      path,
      rps: result.throughput.toFixed(0),
      meanMs: mean.toFixed(2),
      errors: result.errors,
    })
    console.log(JSON.stringify(rows.at(-1)))
  }
  host.child.kill('SIGTERM')
  sidecar.child.kill('SIGTERM')
  await new Promise(done => setTimeout(done, 500))
}
console.table(rows)
