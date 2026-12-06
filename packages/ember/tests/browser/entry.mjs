// The browser entry of the test: it marks the server DOM, then boots the app against it.
import { readState, visitWithRehydration } from '@veneer-ts/ember'
import { createApp } from './app.mjs'

const h1 = globalThis.document.querySelector('h1')
h1.veneerMarker = 'from the server'
globalThis.server = {
  h1,
  button: globalThis.document.querySelector('button'),
  title: globalThis.document.querySelector('title'),
}
globalThis.booted = visitWithRehydration(
  createApp(),
  readState(globalThis.document)?.url ?? '/',
).then(
  () => 'booted',
  error => String(error?.stack ?? error),
)
