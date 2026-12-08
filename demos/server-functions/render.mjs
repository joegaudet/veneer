// The render module of the sidecar for the server functions demo. The browser keeps the server
// DOM in steps 2 to 4, so those renders have the serialization markers of Glimmer. Step 5 boots
// no Ember: a marker in its <textarea> would be text of the field, and the form would post it.
import { createEmberRenderer } from '@veneer-ts/ssr/ember'
import { createApp } from './app.mjs'

const plain = createEmberRenderer({ app: createApp })
const rehydrating = createEmberRenderer({ app: createApp, rehydrate: true })

export const render = request => (request.url.startsWith('/fn/5') ? plain : rehydrating)(request)
