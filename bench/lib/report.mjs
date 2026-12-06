// The summary of the repeated measurements, and the Markdown report.
import { spread } from './stats.mjs'

const MB = 1024 * 1024

/** The metrics of one measurement, flat, for the summary. */
function metrics(measurement) {
  const { c1, c10, coldMemory, afterMemory } = measurement
  return {
    coldStartMs: measurement.coldStartMs,
    readyMs: measurement.readyMs,
    firstRequestMs: measurement.firstRequestMs,
    coldRssMB: coldMemory.total.rss / MB,
    c1p50: c1.p50,
    c1p95: c1.p95,
    c1p99: c1.p99,
    c1mean: c1.mean,
    c1throughput: c1.throughput,
    c10p50: c10.p50,
    c10p95: c10.p95,
    c10p99: c10.p99,
    c10mean: c10.mean,
    c10throughput: c10.throughput,
    afterRssMB: afterMemory.total.rss / MB,
    afterHeapUsedMB: afterMemory.total.heapUsed / MB,
    liveHeapMB: measurement.afterGcMemory.total.heapUsed / MB,
  }
}

/** `{ page: { variant: { metric: { median, min, max, runs } } } }` */
export function summarize(measurements) {
  const summary = {}
  for (const measurement of measurements) {
    const values = metrics(measurement)
    const page = (summary[measurement.page] ??= {})
    const variant = (page[measurement.variant] ??= {})
    for (const [name, value] of Object.entries(values)) (variant[name] ??= []).push(value)
  }
  for (const page of Object.values(summary))
    for (const [variant, values] of Object.entries(page))
      page[variant] = Object.fromEntries(
        Object.entries(values).map(([name, list]) => [name, spread(list)]),
      )
  return summary
}

function number(value) {
  if (!Number.isFinite(value)) return 'n/a'
  if (Math.abs(value) >= 100) return value.toFixed(0)
  if (Math.abs(value) >= 10) return value.toFixed(1)
  return value.toFixed(2)
}

/** "median (min-max)", or the median only for one run. */
function cell(metric) {
  if (!metric) return 'n/a'
  if (metric.runs === 1) return number(metric.median)
  return `${number(metric.median)} (${number(metric.min)}–${number(metric.max)})`
}

function table(header, rows) {
  const line = cells => `| ${cells.join(' | ')} |`
  return [line(header), line(header.map(() => '---')), ...rows.map(line)].join('\n')
}

/** The Markdown report of a run. */
export function markdown(result) {
  const { settings, environment, htmlCheck, summary, variants, pages } = result
  const { machine, node, packages } = environment
  const out = []
  out.push(`# Server render benchmark: FastBoot, Veneer and React (${result.mode} run)`)
  out.push('')
  out.push(
    `${result.date}. ${machine.cpuModel}, ${machine.cpus} cores (${machine.availableParallelism} for Node), ` +
      `${machine.memoryGiB} GiB, ${machine.os}, Node ${node.version}. ` +
      `ember-source ${packages.veneerBuild['ember-source']} in each variant, ` +
      `fastboot ${packages.fastbootServer.fastboot}, ember-cli-fastboot ${packages.fastbootBuild['ember-cli-fastboot']}, ` +
      `ember-cli ${packages.fastbootBuild['ember-cli']}.`,
  )
  out.push('')
  out.push(
    (settings.runs === 1
      ? 'Each value is from one run (a smoke test: do not publish these values). '
      : `Each value is the median of ${settings.runs} runs, with the lowest and the highest value ` +
        'in parentheses. ') +
      `Each run starts new processes. Warm-up: ${settings.warmupSeconds} s at ` +
      `concurrency 10. Then ${settings.c1Seconds} s at concurrency 1 and ${settings.c10Seconds} s ` +
      'at concurrency 10. Times are in milliseconds, from the start of the request to the last ' +
      'byte of the answer.',
  )
  out.push('')

  out.push('## Summary')
  out.push('')
  const reference = variants[0]
  const header = ['Page']
  for (const variant of variants) header.push(`${result.labels[variant]}: mean, c=1`)
  for (const variant of variants) header.push(`${result.labels[variant]}: req/s, c=10`)
  const rows = pages.map(page => {
    const row = [result.pageLabels[page]]
    const base = summary[page][reference]
    for (const variant of variants) {
      const mean = summary[page][variant].c1mean.median
      const ratio = variant === reference ? '' : ` (${(base.c1mean.median / mean).toFixed(2)}×)`
      row.push(`${number(mean)} ms${ratio}`)
    }
    for (const variant of variants) {
      const rps = summary[page][variant].c10throughput.median
      const ratio =
        variant === reference ? '' : ` (${(rps / base.c10throughput.median).toFixed(2)}×)`
      row.push(`${number(rps)}${ratio}`)
    }
    return row
  })
  out.push(table(header, rows))
  out.push('')
  out.push(
    `The factor in parentheses compares the variant with ${result.labels[reference]}: ` +
      'more than 1× is faster.',
  )
  out.push('')

  for (const page of pages) {
    out.push(`## ${result.pageLabels[page]}`)
    out.push('')
    out.push(
      table(
        [
          'Variant',
          'p50, c=1',
          'p95, c=1',
          'p99, c=1',
          'mean, c=1',
          'req/s, c=1',
          'p50, c=10',
          'p95, c=10',
          'p99, c=10',
          'mean, c=10',
          'req/s, c=10',
        ],
        variants.map(variant => {
          const m = summary[page][variant]
          return [
            result.labels[variant],
            cell(m.c1p50),
            cell(m.c1p95),
            cell(m.c1p99),
            cell(m.c1mean),
            cell(m.c1throughput),
            cell(m.c10p50),
            cell(m.c10p95),
            cell(m.c10p99),
            cell(m.c10mean),
            cell(m.c10throughput),
          ]
        }),
      ),
    )
    out.push('')
    const check = htmlCheck.find(entry => entry.page === page)
    out.push(
      table(
        [
          'Variant',
          'Cold start (ms)',
          'RSS at first 200 (MB)',
          'RSS after (MB)',
          'Heap used after (MB)',
          'Live heap (MB)',
          'Answer (KB)',
        ],
        variants.map(variant => {
          const m = summary[page][variant]
          return [
            result.labels[variant],
            cell(m.coldStartMs),
            cell(m.coldRssMB),
            cell(m.afterRssMB),
            cell(m.afterHeapUsedMB),
            cell(m.liveHeapMB),
            number(check.answerBytes[variant] / 1024),
          ]
        }),
      ),
    )
    out.push('')
  }

  out.push('## The HTML check')
  out.push('')
  out.push(
    'Before the measurements, the harness got each page from each variant. The HTML that Ember ' +
      'renders and the data in the page are the same in each variant, after the normalisations ' +
      'of README.md ("The HTML check").',
  )
  out.push('')
  out.push(
    table(
      ['Page', 'Rendered HTML (KB)', 'Same bytes before the white space step'],
      htmlCheck.map(entry => [
        result.pageLabels[entry.page],
        number(entry.renderedBytes / 1024),
        entry.sameBytesBeforeWhitespace ? 'yes' : 'no',
      ]),
    ),
  )
  out.push('')
  out.push(
    'Memory: "RSS after" and "Heap used after" are the values at the end of the load. "Live ' +
      'heap" is the heap used after a full garbage collection. For the sidecar variant, each ' +
      'memory value is the sum of the two processes (the host and the sidecar). The JSON file ' +
      'has the value of each process, and the cold start in two parts (to the "listening" ' +
      'lines, and the first request).',
  )
  out.push('')
  return out.join('\n')
}
