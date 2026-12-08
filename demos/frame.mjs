// The side of a demo in the frame of its explainer page. It reads the origin of the explainer from
// the <meta> tag that the host writes (DEMO_PARENT_ORIGIN, one or more origins separated by
// spaces): never from the URL or the referrer, so
// another site cannot drive the demo. With no parent window, the demo works alone.
import { readStep, stateMessage } from '../docs/site/demos/steps.js'

/** The log that the host wrote into the page: the page request and each call to the sidecar. */
function hostLog() {
  try {
    return JSON.parse(document.getElementById('veneer-demo-log')?.textContent ?? '[]')
  } catch {
    return []
  }
}

/** The files that the browser loaded from the host for this page: the scripts and the styles. */
const browserLog = () =>
  performance
    .getEntriesByType('resource')
    .filter(entry => new URL(entry.name).origin === location.origin)
    .map(entry => ({
      from: 'browser',
      to: 'host',
      method: 'GET',
      path: new URL(entry.name).pathname,
      status: entry.responseStatus || 200,
      ms: Math.round(entry.duration * 10) / 10,
      response: `${entry.encodedBodySize || entry.transferSize} bytes`,
    }))

/** The sites that can frame the demo: the content of the meta tag, separated by spaces. */
export const parentOrigins = content => (content ?? '').split(/\s+/).filter(Boolean)

/** `path(n)` is the URL of step n. The current step is the last part of the path. */
export function frame({ demo, steps, path }) {
  const parents = parentOrigins(document.querySelector('meta[name="veneer-demo-parent"]')?.content)
  if (!parents.length || window.parent === window) return
  const step = Number(location.pathname.split('/').pop())
  window.addEventListener('message', event => {
    if (!parents.includes(event.origin)) return
    const n = readStep(event, { origin: event.origin, demo, steps })
    if (n !== null && n !== step) location.assign(path(n))
  })
  // The demo cannot read the origin of its parent. The browser drops a message for another
  // origin, so only the parent that is in the list gets the state.
  const state = stateMessage(demo, step, [...hostLog(), ...browserLog()])
  for (const parent of parents) window.parent.postMessage(state, parent)
}
