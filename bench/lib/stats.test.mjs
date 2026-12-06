import assert from 'node:assert/strict'
import { test } from 'node:test'
import { percentile, spread, summarize } from './stats.mjs'

test('percentile uses the nearest rank', () => {
  const sorted = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
  assert.equal(percentile(sorted, 0.5), 5)
  assert.equal(percentile(sorted, 0.95), 10)
  assert.equal(percentile(sorted, 0.1), 1)
  assert.equal(percentile(sorted, 0), 1)
  assert.equal(percentile(sorted, 1), 10)
  assert.ok(Number.isNaN(percentile([], 0.5)))
})

test('summarize sorts the latencies and gives the percentiles and the mean', () => {
  const summary = summarize([4, 1, 3, 2])
  assert.equal(summary.count, 4)
  assert.equal(summary.mean, 2.5)
  assert.equal(summary.min, 1)
  assert.equal(summary.p50, 2)
  assert.equal(summary.p99, 4)
  assert.equal(summary.max, 4)
  assert.equal(summary.stddev, Math.sqrt(1.25))
})

test('spread gives the median, the lowest and the highest value of the runs', () => {
  assert.deepEqual(spread([5, 1, 3]), { median: 3, min: 1, max: 5, runs: 3 })
  assert.deepEqual(spread([4, 1, 3, 2]), { median: 2.5, min: 1, max: 4, runs: 4 })
})
