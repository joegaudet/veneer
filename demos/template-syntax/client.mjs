// The browser entries of the template syntax demo. Steps 1, 2 and 4 load only the frame script.
// Step 3 boots the island, so the template string is live.
import { bootIslands } from '@veneer-ts/ember'
import { frame } from '../frame.mjs'
import { SyntaxDemo } from './demo.mjs'

const demo = { demo: 'template-syntax', steps: 4, path: n => `/syntax/${n}` }

export function framed() {
  frame(demo)
}

export function islands() {
  bootIslands({ islands: { SyntaxDemo } })
  for (const island of document.querySelectorAll('[data-veneer-island]'))
    island.setAttribute('data-booted', '')
  frame(demo)
}
