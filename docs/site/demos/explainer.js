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
  status.textContent = `The demo shows step ${state.step} of ${steps}.`
})

// The step buttons show no current step until the demo answers.
mark(0)
frame.src = `${origin}${frame.dataset.path}1`
