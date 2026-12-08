// Steps 2 to 4: the app boots on the server DOM. The calls of the page after the boot (the call
// of the server function and the props request of the refresh) go to the request window of the
// explainer: the page records each `fetch`, then sends its state again.
import { readState, visitWithRehydration } from '@veneer-ts/ember'
import { clip, frame } from '../frame.mjs'
import { DEMO } from './config.mjs'
import { createApp } from './app.mjs'

const send = frame(DEMO)
const calls = []
const original = globalThis.fetch
globalThis.fetch = async (input, init = {}) => {
  const start = performance.now()
  const response = await original(input, init)
  const url = new URL(input instanceof Request ? input.url : String(input), location.href)
  const accept = new Headers(init.headers).get('accept')
  calls.push({
    from: 'browser',
    to: 'host',
    method: init.method ?? 'GET',
    path: `${url.pathname}${url.search}`,
    status: response.status,
    ms: Math.round((performance.now() - start) * 10) / 10,
    request: init.body !== undefined ? String(init.body) : accept ? `Accept: ${accept}` : undefined,
    response: clip(await response.clone().text()),
  })
  // The last calls only: the explainer shows 20 entries for a step.
  send?.(calls.slice(-8))
  // The answer itself: VeneerService#refresh reads `redirected` and `url`.
  return response
}

await visitWithRehydration(createApp(), readState(document)?.url ?? location.pathname)
document.querySelector('main').setAttribute('data-booted', '')
