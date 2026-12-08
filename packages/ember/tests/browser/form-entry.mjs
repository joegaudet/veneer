// The browser entry of the form test. The app replaces the HTML of the server render in `#app`
// (this test does not rehydrate), then visits the page.
import { createApp } from './form-app.mjs'

globalThis.document.getElementById('app').replaceChildren()
createApp({ rootElement: '#app' })
  .visit('/')
  .then(
    () => (globalThis.rendered = true),
    error => (globalThis.rendered = String(error?.stack ?? error)),
  )
