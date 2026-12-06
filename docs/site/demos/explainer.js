// The explainer side of a demo page. A click on a step shows its explanation and asks the demo in
// the frame to show the step. The step button is marked as current when the demo says that it
// shows that step. The frame is the only window that this page sends to or reads from.
import { readState, stepMessage } from './steps.js'

const frame = document.querySelector('iframe.demo-frame')
const origin = frame.dataset.demoOrigin
const demo = frame.dataset.demo
const steps = Number(frame.dataset.steps)
const status = document.querySelector('.demo-status')
const buttons = [...document.querySelectorAll('.demo-steps [data-step]')]

function show(step) {
  for (const panel of document.querySelectorAll('.demo-explain[data-step]'))
    panel.hidden = Number(panel.dataset.step) !== step
}

const NAMES = { browser: 'Browser', host: 'Hono host', sidecar: 'Sidecar' }
const list = document.querySelector('.demo-log-list')

/** An element with text only: the log has HTML of the demo, which must not become markup here. */
function element(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

/** Shows the request log of the step: one line for each request, with its body and answer. */
function showLog(log) {
  list.replaceChildren(
    ...log.map(entry => {
      const item = element('li', 'demo-log-entry')
      const line = element('div', 'demo-log-line')
      const ends = element('span', 'demo-log-ends', `${NAMES[entry.from]} → ${NAMES[entry.to]}`)
      ends.dataset.from = entry.from
      ends.dataset.to = entry.to
      const status = element('span', 'demo-log-status', String(entry.status))
      status.dataset.ok = String(entry.status < 400)
      line.append(
        ends,
        element('code', 'demo-log-request-line', `${entry.method} ${entry.path}`),
        status,
        element('span', 'demo-log-ms', `${entry.ms} ms`),
      )
      item.append(line)
      if (entry.request !== undefined || entry.response !== undefined) {
        const details = element('details')
        details.append(element('summary', '', 'Body and answer'))
        if (entry.request !== undefined) {
          details.append(element('p', 'demo-log-label', 'Request'))
          details.append(element('pre', 'demo-log-request', entry.request))
        }
        if (entry.response !== undefined) {
          details.append(element('p', 'demo-log-label', 'Answer'))
          details.append(element('pre', 'demo-log-response', entry.response))
        }
        item.append(details)
      }
      return item
    }),
  )
}

function mark(step) {
  for (const button of buttons)
    if (Number(button.dataset.step) === step) button.setAttribute('aria-current', 'step')
    else button.removeAttribute('aria-current')
}

for (const button of buttons) {
  button.addEventListener('click', () => {
    const step = Number(button.dataset.step)
    show(step)
    status.textContent = `Moving the demo to step ${step}…`
    frame.contentWindow.postMessage(stepMessage(demo, step), origin)
  })
}

window.addEventListener('message', event => {
  if (event.source !== frame.contentWindow) return
  const state = readState(event, { origin, demo, steps })
  if (!state) return
  mark(state.step)
  show(state.step)
  showLog(state.log)
  status.textContent = `The demo shows step ${state.step} of ${steps}.`
})

// The step buttons show no current step until the demo answers.
mark(0)
frame.src = `${origin}${frame.dataset.path}1`
