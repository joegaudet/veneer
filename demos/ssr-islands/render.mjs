// The render module of the sidecar for the SSR demo. Step 4 renders with the serialization markers
// of Glimmer, so the browser can keep the server DOM. The other steps render plain HTML.
import { createEmberRenderer, createIslandRenderer } from '@veneer-ts/ssr/ember'
import { createApp } from './app.mjs'
import { PostLikes } from './islands.mjs'

const plain = createEmberRenderer({ app: createApp })
const rehydrating = createEmberRenderer({ app: createApp, rehydrate: true })

export const render = request => (request.url.startsWith('/ssr/4') ? rehydrating : plain)(request)
export const renderIsland = createIslandRenderer({ islands: { PostLikes } })
