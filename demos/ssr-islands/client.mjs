// The browser entries of the SSR demo, one for each kind of page. Step 1 and step 2 load only the
// frame script: no Ember. Step 3 boots the islands. Step 4 boots the app on the server DOM.
import { bootIslands, readState, visitWithRehydration } from '@veneer-ts/ember'
import { frame } from '../frame.mjs'
import { createApp } from './app.mjs'
import { PostLikes } from './islands.mjs'

const demo = { demo: 'ssr-islands', steps: 4, path: n => `/ssr/${n}` }

export function framed() {
  frame(demo)
}

export function islands() {
  bootIslands({ islands: { PostLikes } })
  for (const island of document.querySelectorAll('[data-veneer-island]'))
    island.setAttribute('data-booted', '')
  frame(demo)
}

/**
 * Boots the app on the server DOM, then shows how many server nodes Ember kept: the elements and
 * the text. Not the comments: rehydration removes the markers of Glimmer on purpose.
 */
export async function rehydrate() {
  const walker = document.createTreeWalker(
    document.querySelector('main'),
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
  )
  const server = []
  while (walker.nextNode()) server.push(walker.currentNode)
  await visitWithRehydration(createApp(), readState(document)?.url ?? location.pathname)
  const kept = server.filter(node => node.isConnected).length
  const note = document.createElement('p')
  note.id = 'kept'
  note.className = 'kept'
  note.dataset.kept = `${kept}/${server.length}`
  note.textContent = `${kept} of ${server.length} server DOM nodes kept`
  document.body.append(note)
  frame(demo)
}
