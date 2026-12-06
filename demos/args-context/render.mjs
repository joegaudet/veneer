// The render module of the context sidecar: the pages and the island of the args and context demo.
import { createEmberRenderer, createIslandRenderer } from '@veneer-ts/ssr/ember'
import { createApp } from './app.mjs'
import { OptionsCard } from './options-card.mjs'

export const render = createEmberRenderer({ app: createApp })
export const renderIsland = createIslandRenderer({ islands: { OptionsCard } })
