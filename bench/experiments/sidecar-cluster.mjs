// The render sidecar with a pool of worker processes: `node:cluster` forks WORKERS processes, and
// each one serves the same port (https://nodejs.org/api/cluster.html). The sidecar of
// @veneer-ts/ssr is one process today, so it uses one core. This is the experiment of a pool.
import cluster from 'node:cluster'
import { createSidecar } from '@veneer-ts/ssr'

const workers = Number(process.env.WORKERS ?? 1)
const port = Number(process.env.PORT)

if (cluster.isPrimary) {
  let ready = 0
  for (let i = 0; i < workers; i++) cluster.fork()
  cluster.on('listening', () => {
    if (++ready === workers) console.log(`sidecar-cluster: listening on http://127.0.0.1:${port}`)
  })
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.on(signal, () => {
      for (const worker of Object.values(cluster.workers)) worker.kill()
      process.exit(0)
    })
} else {
  const { render } = await import('../veneer/dist/ssr.js')
  createSidecar({ render }).listen(port, '127.0.0.1')
}
