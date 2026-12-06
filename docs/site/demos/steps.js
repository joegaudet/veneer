// The messages between an explainer page (joegaudet.com/veneer/demos/<name>/) and its demo in the
// frame (veneer.joegaudet.com). The explainer sends a step; the demo shows that step, then sends
// its state. Each side reads a message only from the one origin that it expects
// (https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage#security_concerns).
// The demo bundles import this file too, so the two sides use the same rules.

export const STEP = 'veneer-demo:step'
export const STATE = 'veneer-demo:state'

/** The message that asks the demo to show a step. */
export const stepMessage = (demo, step) => ({ type: STEP, demo, step })

/** The message that tells the explainer which step the demo shows. */
export const stateMessage = (demo, step) => ({ type: STATE, demo, step })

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

/** In the explainer: the state of the demo, or null. */
export function readState(event, options) {
  const step = read(event, STATE, options)
  return step === null ? null : { step }
}
