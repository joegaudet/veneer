// The entry of the SSR bundle of the Veneer variant (veneer/build.mjs writes veneer/dist/ssr.js).
// The Node host imports `render`, and the sidecar CLI loads the same file:
// `veneer-sidecar veneer/dist/ssr.js`.
import { createEmberRenderer } from '@veneer-ts/ssr/ember'
import { createApp } from './app.js'

export const render = createEmberRenderer({ app: createApp })
