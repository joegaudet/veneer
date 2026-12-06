// Step 2: the island boots on stock ember-source, then the frame script talks to the explainer.
import { bootIslands } from '@veneer-ts/ember'
import { frame } from '../frame.mjs'
import { DEMO } from './config.mjs'
import { OptionsCard } from './options-card.mjs'

bootIslands({ islands: { OptionsCard } })
for (const island of document.querySelectorAll('[data-veneer-island]'))
  island.setAttribute('data-booted', '')
frame(DEMO)
