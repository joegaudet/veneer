// pnpm --filter @veneer-ts/ssr bench [requests]
//
// Renders the blog app of the tests in Node, one request after the other, and prints the time
// for each request and the heap. Build the package first (`pnpm build`). The hooks of
// `@veneer-ts/ssr/register` resolve the bare Ember names, so the app runs with no bundle.
import { performance } from 'node:perf_hooks'
import { render } from '../tests/fixtures/blog-app.mjs'

const requests = Number(process.argv[2] ?? 500)
const request = i => ({
  url: i % 2 === 0 ? '/' : `/posts/${i}`,
  headers: {},
  props: i % 4 === 1 ? { post: { title: `Post ${i}`, tags: ['ember', 'ssr'] } } : {},
})

const first = performance.now()
await render(request(0))
const boot = performance.now() - first

for (let i = 1; i <= 50; i++) await render(request(i)) // warm up

const times = []
for (let i = 0; i < requests; i++) {
  const start = performance.now()
  const result = await render(request(i))
  times.push(performance.now() - start)
  if (result.status !== 200) throw new Error(`status ${result.status} for ${request(i).url}`)
}
times.sort((a, b) => a - b)
const at = p => times[Math.min(times.length - 1, Math.floor(p * times.length))].toFixed(2)
const mean = (times.reduce((sum, t) => sum + t, 0) / times.length).toFixed(2)
const heap = (process.memoryUsage().heapUsed / 1024 / 1024).toFixed(0)

console.log(`node ${process.versions.node}, ${requests} requests, one after the other`)
console.log(`first request (boot): ${boot.toFixed(0)} ms`)
console.log(`mean ${mean} ms, p50 ${at(0.5)} ms, p95 ${at(0.95)} ms, p99 ${at(0.99)} ms`)
console.log(`heap used: ${heap} MB`)
