// The render module of the sidecar for the typed routing demo.
import { createEmberRenderer } from '@veneer-ts/ssr/ember'
import { createApp } from './app.mjs'

export const render = createEmberRenderer({ app: createApp })
