// The messages between an explainer page (ember-workbench.dev/veneer/demos/<name>/) and its demo in the
// frame (veneer.ember-workbench.dev). The explainer sends a step; the demo shows that step, then sends
// its state. Each side reads a message only from the one origin that it expects
// (https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage#security_concerns).
// The demo bundles import this file too, so the two sides use the same rules.

export const STEP = 'veneer-demo:step'
export const STATE = 'veneer-demo:state'

/** The message that asks the demo to show a step. */
export const stepMessage = (demo, step) => ({ type: STEP, demo, step })

/**
 * The message that tells the explainer which step the demo shows, with the request log of that
 * step: each request from the browser to the host, and from the host to the sidecar.
 */
export const stateMessage = (demo, step, log = []) => ({ type: STATE, demo, step, log })

/** The ends of a request in the log. */
const ENDS = new Set(['browser', 'host', 'sidecar'])
/** The most entries that the explainer shows for one step. */
export const MAX_LOG = 20

const text = value => typeof value === 'string'
const number = value => typeof value === 'number' && Number.isFinite(value)

/** One entry of the log, with only the known fields, or null when its shape is wrong. */
function entry(value) {
  if (typeof value !== 'object' || value === null) return null
  const { from, to, method, path, status, ms, request, response } = value
  if (!ENDS.has(from) || !ENDS.has(to) || !text(method) || !text(path)) return null
  if (!number(status) || !number(ms)) return null
  if ((request !== undefined && !text(request)) || (response !== undefined && !text(response)))
    return null
  return { from, to, method, path, status, ms, request, response }
}

/** The step of a message, or null. Each part must match: origin, type, demo and a step in range. */
function read(event, type, { origin, demo, steps }) {
  const data = event?.data
  if (event?.origin !== origin || typeof data !== 'object' || data === null) return null
  if (data.type !== type || data.demo !== demo) return null
  const { step } = data
  return Number.isInteger(step) && step >= 1 && step <= steps ? step : null
}

/** In the demo: the step that the explainer asks for, or null. */
export const readStep = (event, options) => read(event, STEP, options)

/** In the explainer: the state of the demo and its request log, or null. */
export function readState(event, options) {
  const step = read(event, STATE, options)
  if (step === null) return null
  const log = Array.isArray(event.data.log) ? event.data.log : []
  return {
    step,
    log: log
      .slice(0, MAX_LOG)
      .map(entry)
      .filter(item => item !== null)
      .map(item => JSON.parse(JSON.stringify(item))),
  }
}
