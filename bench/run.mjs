// node run.mjs [--quick] [--runs 5] [--warmup 3] [--c1 5] [--c10 10]
//              [--variants fastboot,veneer,veneer-sidecar,react] [--pages about,posts,post]
//              [--machine NAME]
//
// The server render benchmark: FastBoot, Veneer and React on the same blog. Build first
// (`pnpm build` in this folder). README.md tells what the harness measures, and how.
//
// 1. The HTML check: each variant renders each page one time, and the harness stops when the
//    variants do not give the same HTML (lib/html.mjs).
// 2. For each run, each page and each variant (the order of the variants turns with each run):
//    new processes, the cold start (from the start of the processes to the first 200 answer),
//    the RSS at that time, a warm-up, the latency at concurrency 1 and 10, the throughput, and
//    the memory after the load.
// 3. The result: results/<date>-<machine>.json (each measurement and the environment), and the
//    Markdown table, on stdout and in results/<date>-<machine>.md.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { get, load } from './lib/client.mjs'
import { environment } from './lib/environment.mjs'
import { compareAnswers } from './lib/html.mjs'
import { BENCH } from './lib/processes.mjs'
import { markdown, summarize } from './lib/report.mjs'
import { summarize as latencySummary } from './lib/stats.mjs'
import { PAGES, VARIANTS } from './lib/variants.mjs'

const { values: options } = parseArgs({
  options: {
    quick: { type: 'boolean', default: false },
    runs: { type: 'string' },
    warmup: { type: 'string' },
    c1: { type: 'string' },
    c10: { type: 'string' },
    variants: { type: 'string', default: Object.keys(VARIANTS).join(',') },
    pages: { type: 'string', default: Object.keys(PAGES).join(',') },
    machine: { type: 'string' },
  },
})

// The quick mode is a smoke test: one run with short loads, in less than a minute.
const defaults = options.quick
  ? { runs: 1, warmupSeconds: 0.5, c1Seconds: 1, c10Seconds: 1.5 }
  : { runs: 5, warmupSeconds: 5, c1Seconds: 10, c10Seconds: 10 }
const settings = {
  runs: Number(options.runs ?? defaults.runs),
  warmupSeconds: Number(options.warmup ?? defaults.warmupSeconds),
  c1Seconds: Number(options.c1 ?? defaults.c1Seconds),
  c10Seconds: Number(options.c10 ?? defaults.c10Seconds),
  readyTimeoutSeconds: 60,
}
const variants = options.variants.split(',')
const pages = options.pages.split(',')
for (const variant of variants) if (!VARIANTS[variant]) throw new Error(`no variant ${variant}`)
for (const page of pages) if (!PAGES[page]) throw new Error(`no page ${page}`)

for (const build of ['fastboot/dist/package.json', 'veneer/dist/ssr.js'])
  if (!existsSync(join(BENCH, build))) {
    console.error(`bench: ${build} is missing. Run \`pnpm build\` in bench/ first.`)
    process.exit(1)
  }
if (process.version !== 'v24.11.1')
  console.warn(`bench: Node ${process.version}. The published numbers use Node v24.11.1.`)

const MB = 1024 * 1024
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

function withTimeout(promise, seconds, what) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${what}: no answer in ${seconds} s`)),
      seconds * 1000,
    )
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

/** Starts the processes of `variant` and waits until each one listens. */
async function startVariant(variant) {
  const started = await VARIANTS[variant].start()
  try {
    const readies = await withTimeout(
      Promise.all(started.processes.map(server => server.ready)),
      settings.readyTimeoutSeconds,
      `${variant}: the start`,
    )
    return { ...started, readyAt: Math.max(...readies.map(ready => ready.at)) }
  } catch (error) {
    await stopVariant(started)
    throw error
  }
}

async function stopVariant({ processes }) {
  await Promise.all(processes.map(server => server.stop()))
}

/** The memory of each process of a variant, and the sum. With `gc`, after a full GC. */
async function memoryOf(processes, options) {
  const byProcess = {}
  const total = { rss: 0, heapUsed: 0, heapTotal: 0 }
  for (const server of processes) {
    const memory = await server.memory(options)
    byProcess[server.name] = memory
    for (const key of Object.keys(total)) total[key] += memory[key]
  }
  return { total, byProcess }
}

function stderrOf(processes) {
  return processes.map(server => `${server.name}:\n${server.stderr()}`).join('\n')
}

/** Step 1: each variant renders each page one time. */
async function htmlCheck() {
  const answers = Object.fromEntries(pages.map(page => [page, {}]))
  for (const variant of variants) {
    const running = await startVariant(variant)
    try {
      for (const page of pages) {
        const answer = await get(running.port, PAGES[page].path, false)
        if (answer.status !== 200)
          throw new Error(
            `${variant} ${PAGES[page].path}: status ${answer.status}\n${stderrOf(running.processes)}`,
          )
        answers[page][variant] = answer.body.toString('utf8')
      }
    } finally {
      await stopVariant(running)
    }
  }
  return pages.map(page => compareAnswers(page, answers[page]))
}

/** Step 2: one measurement of one variant and one page, with new processes. */
async function measure(variant, page) {
  const { path } = PAGES[page]
  const running = await startVariant(variant)
  const { port, processes } = running
  try {
    const first = await get(port, path, false)
    const firstAt = performance.now()
    if (first.status !== 200)
      throw new Error(`${variant} ${path}: status ${first.status}\n${stderrOf(processes)}`)
    const coldMemory = await memoryOf(processes)

    const warmup = await load({
      port,
      path,
      concurrency: 10,
      durationMs: settings.warmupSeconds * 1000,
    })
    const c1 = await load({ port, path, concurrency: 1, durationMs: settings.c1Seconds * 1000 })
    const c10 = await load({ port, path, concurrency: 10, durationMs: settings.c10Seconds * 1000 })
    const afterMemory = await memoryOf(processes)
    const afterGcMemory = await memoryOf(processes, { gc: true })
    const errors = warmup.errors + c1.errors + c10.errors
    if (errors > 0)
      throw new Error(`${variant} ${path}: ${errors} answers were not 200\n${stderrOf(processes)}`)

    const loadResult = result => ({
      ...latencySummary(result.latencies),
      throughput: result.throughput,
      elapsedMs: result.elapsedMs,
      bytes: result.bytes,
      errors: result.errors,
    })
    return {
      variant,
      page,
      coldStartMs: firstAt - running.startedAt,
      readyMs: running.readyAt - running.startedAt,
      firstRequestMs: firstAt - running.readyAt,
      coldMemory,
      warmupRequests: warmup.latencies.length,
      c1: loadResult(c1),
      c10: loadResult(c10),
      afterMemory,
      afterGcMemory,
      // The load of the machine at the end: other work on a shared machine shows here.
      loadAverage: os.loadavg(),
    }
  } finally {
    await stopVariant(running)
  }
}

const labels = Object.fromEntries(variants.map(variant => [variant, VARIANTS[variant].label]))
const pageLabels = Object.fromEntries(pages.map(page => [page, PAGES[page].label]))
const perMeasurement = 1 + settings.warmupSeconds + settings.c1Seconds + settings.c10Seconds
const estimate = Math.round((settings.runs * pages.length * variants.length * perMeasurement) / 60)
console.log(
  `bench: ${options.quick ? 'quick' : 'full'} run, ${settings.runs} run(s) x ${pages.length} page(s) x ` +
    `${variants.length} variant(s), about ${estimate} min. Node ${process.version}.`,
)

const startedAt = Date.now()
const env = environment()
console.log('bench: the HTML check')
const check = await htmlCheck()
for (const entry of check)
  console.log(
    `  ${pageLabels[entry.page]}: the same HTML in each variant (${(entry.renderedBytes / 1024).toFixed(1)} KB` +
      `${entry.sameBytesBeforeWhitespace ? ', the same bytes' : ', the same after the white space step'})`,
  )

const measurements = []
for (let run = 1; run <= settings.runs; run++) {
  // The order of the variants turns with each run, so a slow time of the machine does not
  // always fall on the same variant.
  const order = variants.map((_, index) => variants[(index + run - 1) % variants.length])
  for (const page of pages) {
    for (const variant of order) {
      const measurement = await measure(variant, page)
      measurements.push({ run, ...measurement })
      console.log(
        `  run ${run} ${PAGES[page].path} ${variant}: cold ${measurement.coldStartMs.toFixed(0)} ms, ` +
          `c=1 mean ${measurement.c1.mean.toFixed(2)} ms p99 ${measurement.c1.p99.toFixed(2)} ms, ` +
          `c=10 ${measurement.c10.throughput.toFixed(0)} req/s, ` +
          `RSS ${(measurement.afterMemory.total.rss / MB).toFixed(0)} MB`,
      )
      await wait(250)
    }
  }
}

const date = new Date()
const day = date.toISOString().slice(0, 10)
const machine = (options.machine ?? os.hostname()).toLowerCase().replace(/[^a-z0-9-]+/g, '-')
const result = {
  schema: 1,
  date: date.toISOString(),
  mode: options.quick ? 'quick' : 'full',
  durationSeconds: Math.round((Date.now() - startedAt) / 1000),
  settings,
  client: 'lib/client.mjs: node:http, keep-alive, one connection for each concurrent client',
  variants,
  pages,
  labels,
  pageLabels,
  environment: { ...env, loadAverageAtEnd: os.loadavg() },
  htmlCheck: check,
  measurements,
  summary: summarize(measurements),
}
const report = markdown(result)
const name = `${day}-${machine}${options.quick ? '-quick' : ''}`
mkdirSync(join(BENCH, 'results'), { recursive: true })
writeFileSync(join(BENCH, 'results', `${name}.json`), `${JSON.stringify(result, null, 2)}\n`)
writeFileSync(join(BENCH, 'results', `${name}.md`), `${report}\n`)
console.log('')
console.log(report)
console.log(`bench: results/${name}.json and results/${name}.md (${result.durationSeconds} s)`)
