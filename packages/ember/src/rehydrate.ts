import type Application from '@ember/application'
import type { BootOptions } from '@ember/engine/instance'
import { VERSION } from '@ember/version'

// A shim on private APIs of ember-source, pinned to 7.4.x:
//
// - `_renderMode` is a private boot option (ember-source 7.4.2,
//   dist/dev/packages/@ember/application/instance.js, BootOptions, lines 314-446).
// - `service:-dom-builder` reads it and gives the `serializeBuilder` ('serialize') or the
//   `rehydrationBuilder` ('rehydrate') of Glimmer
//   (dist/dev/packages/shared-chunks/setup-registry-Lc-bhMmS.js, lines 940-955).
// - The rehydration builder starts at the first comment `%+b:0%`
//   (`SERIALIZATION_FIRST_NODE_STRING`, dist/dev/packages/shared-chunks/rehydrate-builder-B3wE1O5a.js).
//
// FastBoot used the same machinery. No RFC makes rehydration public yet: test the shim again
// before a change of the version (packages/ember/tests/rehydrate.test.ts and the browser test).

/** The first node of a server render with markers: `SERIALIZATION_FIRST_NODE_STRING`. */
export const SERIALIZATION_FIRST_NODE = '%+b:0%'
const SERIALIZATION_LAST_NODE = '%-b:0%'

/** The versions of ember-source that the rehydration shim supports: 7.4.x. */
export const REHYDRATION_EMBER_VERSIONS = /^7\.4\.\d+(?:[-+].*)?$/

const COMMENT_NODE = 8

function marker(root: ParentNode, value: string): ChildNode | undefined {
  for (let node = root.firstChild; node; node = node.nextSibling)
    if (node.nodeType === COMMENT_NODE && node.nodeValue === value) return node
  return undefined
}

/**
 * True when the browser can keep the server DOM in `root`: the server rendered with
 * `rehydrate: true` (the markers are in `root`), and the version of Ember is one that the shim
 * supports.
 */
export function canRehydrate(root: ParentNode, version: string = VERSION): boolean {
  return REHYDRATION_EMBER_VERSIONS.test(version) && !!marker(root, SERIALIZATION_FIRST_NODE)
}

/** Removes the server DOM from `root`: from the first marker to the last, both included. */
function removeServerDom(root: ParentNode): void {
  let node: ChildNode | null = marker(root, SERIALIZATION_FIRST_NODE) ?? null
  while (node) {
    const next: ChildNode | null = node.nextSibling
    root.removeChild(node)
    if (node.nodeType === COMMENT_NODE && node.nodeValue === SERIALIZATION_LAST_NODE) return
    node = next
  }
}

/** The boot options of `app.visit()`, with `rootElement` as an element. */
export type RehydrationOptions = Omit<BootOptions, '_renderMode' | 'rootElement'> & {
  /** The element that has the server DOM of the app. The default is `document.body`. */
  rootElement?: Element
}

/**
 * Boots the app against the DOM that the server rendered with `rehydrate: true`, and keeps
 * that DOM: Glimmer takes over each node, and does not render it again. It calls
 * `app.visit(url, { ...options, _renderMode: 'rehydrate' })`
 * (https://api.emberjs.com/ember/release/classes/Application/methods/visit?anchor=visit).
 *
 * - `url` is the URL of the app, as `app.visit()` takes it. The state script of the page has
 *   it: `readState(document)?.url`.
 * - Make the app with `autoboot: false`.
 * - With no markers in the root (for example, the host fell back to an empty body), the app
 *   renders as usual.
 * - On a version of Ember that the shim does not support, it removes the server DOM, and the
 *   app renders again, as with no rehydration.
 *
 * ```ts
 * import { readState, visitWithRehydration } from '@veneer-ts/ember'
 * import Application from './app'
 *
 * const app = Application.create({ autoboot: false })
 * visitWithRehydration(app, readState(document)?.url ?? location.pathname)
 * ```
 */
export function visitWithRehydration(
  app: Pick<Application, 'visit'>,
  url: string,
  options: RehydrationOptions = {},
): Promise<unknown> {
  const root = options.rootElement ?? document.body
  // Ember types `rootElement` as a SimpleDOM element. In the browser it is a DOM element.
  const boot: BootOptions = {
    ...options,
    rootElement: root as unknown as BootOptions['rootElement'],
  }
  if (canRehydrate(root)) return app.visit(url, { ...boot, _renderMode: 'rehydrate' })
  if (marker(root, SERIALIZATION_FIRST_NODE)) {
    console.warn(
      `veneer: rehydration supports ember-source 7.4.x, not ${VERSION}. The app renders again.`,
    )
    removeServerDom(root)
  }
  return app.visit(url, boot)
}
