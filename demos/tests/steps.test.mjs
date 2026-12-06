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
  const demo = { ...options, origin: 'https://veneer.joegaudet.com' }
  const message = stateMessage('ssr-islands', 2)
  assert.deepEqual(readState(event(message, demo.origin), demo), { step: 2 })
  assert.equal(readState(event(message, options.origin), demo), null)
  assert.equal(readState(event(stepMessage('ssr-islands', 2), demo.origin), demo), null)
})
