import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readState, readStep, stateMessage, stepMessage } from '../../docs/site/demos/steps.js'

const options = { origin: 'https://joegaudet.com', demo: 'ssr-islands', steps: 4 }
const event = (data, origin = options.origin) => ({ data, origin })

test('a step message goes through, and only from the origin of the explainer', () => {
  assert.equal(readStep(event(stepMessage('ssr-islands', 3)), options), 3)
  assert.equal(
    readStep(event(stepMessage('ssr-islands', 3), 'https://evil.example'), options),
    null,
  )
  assert.equal(
    readStep(event(stepMessage('ssr-islands', 3), 'http://joegaudet.com'), options),
    null,
  )
})

test('a step message for another demo, or out of range, is dropped', () => {
  assert.equal(readStep(event(stepMessage('template-syntax', 1)), options), null)
  for (const step of [0, 5, 1.5, '2', null]) {
    assert.equal(
      readStep(event({ type: 'veneer-demo:step', demo: 'ssr-islands', step }), options),
      null,
    )
  }
  assert.equal(readStep(event('veneer-demo:step'), options), null)
  assert.equal(readStep(event(null), options), null)
})

test('a state message goes through, and only from the origin of the demo', () => {
  const demo = { ...options, origin: 'https://veneer.ember-workbench.dev' }
  const message = stateMessage('ssr-islands', 2)
  assert.deepEqual(readState(event(message, demo.origin), demo), { step: 2, log: [] })
  assert.equal(readState(event(message, options.origin), demo), null)
  assert.equal(readState(event(stepMessage('ssr-islands', 2), demo.origin), demo), null)
})

test('a state message carries the request log of the step, and only entries of the right shape', () => {
  const demo = { ...options, origin: 'https://veneer.ember-workbench.dev' }
  const entry = {
    from: 'host',
    to: 'sidecar',
    method: 'POST',
    path: '/api/render',
    status: 200,
    ms: 12.5,
    request: '{"url":"/ssr/2"}',
    response: '{"status":200}',
  }
  const message = stateMessage('ssr-islands', 2, [entry, { from: 'evil', to: 'host' }, 'nope'])
  assert.deepEqual(readState(event(message, demo.origin), demo), { step: 2, log: [entry] })
  assert.deepEqual(readState(event(stateMessage('ssr-islands', 2), demo.origin), demo), {
    step: 2,
    log: [],
  })
  const many = Array.from({ length: 50 }, () => entry)
  assert.equal(
    readState(event(stateMessage('ssr-islands', 2, many), demo.origin), demo).log.length,
    20,
  )
})
