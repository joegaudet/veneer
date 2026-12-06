// The side of a demo in the frame of its explainer page. It reads the origin of the explainer from
// the <meta> tag that the host writes (DEMO_PARENT_ORIGIN): never from the URL or the referrer, so
// another site cannot drive the demo. With no parent window, the demo works alone.
import { readStep, stateMessage } from '../docs/site/demos/steps.js'

/** `path(n)` is the URL of step n. The current step is the last part of the path. */
export function frame({ demo, steps, path }) {
  const parent = document.querySelector('meta[name="veneer-demo-parent"]')?.content
  if (!parent || window.parent === window) return
  const step = Number(location.pathname.split('/').pop())
  window.addEventListener('message', event => {
    const n = readStep(event, { origin: parent, demo, steps })
    if (n !== null && n !== step) location.assign(path(n))
  })
  window.parent.postMessage(stateMessage(demo, step), parent)
}
