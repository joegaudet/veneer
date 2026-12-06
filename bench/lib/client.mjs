// The load client of the harness: a small HTTP client on `node:http`, in the process of the
// harness. It measures each request with `process.hrtime.bigint()`, from the start of the request
// to the last byte of the body, and keeps each value. autocannon 9.0.0 records whole
// milliseconds (lib/histUtil.js: `lowestDiscernibleValue: 1`) and has no p95, and a render of
// the benchmark takes 1 to 20 ms. So the harness does not use it.
import http from 'node:http'

/** One GET request on `agent`. Resolves with the status, the body and the time in ms. */
export function get(port, path, agent) {
  return new Promise((resolve, reject) => {
    const started = process.hrtime.bigint()
    const request = http.request({ host: '127.0.0.1', port, path, method: 'GET', agent }, res => {
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('end', () =>
        resolve({
          status: res.statusCode,
          body: Buffer.concat(chunks),
          ms: Number(process.hrtime.bigint() - started) / 1e6,
        }),
      )
      res.on('error', reject)
    })
    request.on('error', reject)
    request.end()
  })
}

/**
 * Sends GET requests to `path` from `concurrency` clients, each with its own keep-alive
 * connection, for `durationMs`. Each client sends its next request when the last one ends. A
 * request that starts before the end of the time is counted.
 */
export async function load({ port, path, concurrency, durationMs }) {
  const agent = new http.Agent({ keepAlive: true, maxSockets: concurrency })
  const latencies = []
  let errors = 0
  let bytes = 0
  const started = performance.now()
  const deadline = started + durationMs
  const client = async () => {
    while (performance.now() < deadline) {
      const { status, body, ms } = await get(port, path, agent)
      bytes += body.length
      if (status === 200) latencies.push(ms)
      else errors++
    }
  }
  await Promise.all(Array.from({ length: concurrency }, client))
  const elapsedMs = performance.now() - started
  agent.destroy()
  return { latencies, errors, bytes, elapsedMs, throughput: latencies.length / (elapsedMs / 1000) }
}
