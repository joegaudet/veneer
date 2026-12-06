import { renderComponent } from '@ember/renderer'
import { destroy } from '@ember/destroyable'
import { createDocument } from 'simple-dom'
import Serializer from '@simple-dom/serializer'
import voidMap from '@simple-dom/void-map'
import type { SimpleDocument } from '@simple-dom/interface'

export interface RenderToStringOptions {
  /** The args of the component (`@name`). */
  args?: Record<string, unknown>
  /**
   * The owner of the component: services and other lookups come from it. For example, an
   * `ApplicationInstance`. Without an owner, each render gets a new empty owner.
   */
  owner?: object
}

const serializer = new Serializer(voidMap)

// renderComponent keeps one renderer for each owner, with the document of the first render
// (RENDERER_CACHE in ember-source). Keep one document for each owner too.
const documents = new WeakMap<object, SimpleDocument>()
function documentFor(owner: object): SimpleDocument {
  let document = documents.get(owner)
  if (!document) {
    document = createDocument()
    documents.set(owner, document)
  }
  return document
}

/**
 * Work-around for ember-source 7.4.2: renderComponent reads the global `Element`
 * (dist/dev/packages/shared-chunks/index-CIxO0NXy.js, line 1590:
 * `if (!existing && into instanceof Element)`), and Node has no `Element`. When there is no
 * `Element`, this defines one for the length of the synchronous call, and removes it after.
 * No SimpleDOM element is an instance of it, so Ember does not clear the element.
 */
function withElement<T>(render: () => T): T {
  if ('Element' in globalThis) return render()
  Object.defineProperty(globalThis, 'Element', {
    value: class Element {},
    configurable: true,
    writable: true,
  })
  try {
    return render()
  } finally {
    Reflect.deleteProperty(globalThis, 'Element')
  }
}

/** A render that stays: Ember renders it again after a change of tracked state. */
export interface LiveRender {
  /** The HTML of the component now. */
  html(): string
  /**
   * Destroys the render. Without an owner in the options, it also destroys the new owner. Your
   * own owner stays.
   */
  destroy(): void
}

/**
 * Renders one component in Node, and keeps the render. After a change of tracked state, Ember
 * renders the component again in a later task: `await renderSettled()` (from '@ember/renderer')
 * before you read the HTML again. Call `destroy()` at the end of the test.
 *
 * The render is not interactive, as for `renderToString`: modifiers do not run.
 */
export function renderLive(component: object, options: RenderToStringOptions = {}): LiveRender {
  const owner = options.owner ?? {}
  const document = documentFor(owner)
  const into = document.createElement('div')
  let result: ReturnType<typeof renderComponent>
  try {
    result = withElement(() =>
      renderComponent(component, {
        into,
        owner,
        args: options.args ?? {},
        // `document`, `isInteractive` and `hasDOM` go to the renderer (BaseRenderer.strict).
        env: { document, isInteractive: false, hasDOM: false },
      }),
    )
  } catch (error) {
    // The new owner is only for this render: destroy it after an error too.
    if (!options.owner) destroy(owner)
    throw error
  }
  return {
    html: () => serializer.serializeChildren(into),
    // Ember keeps a renderer in a global list while it has roots, and renders a root again when
    // its tracked state changes. To destroy the new owner destroys its renderer and the roots.
    // Your own owner stays: only the root goes.
    destroy: () => (options.owner ? result.destroy() : destroy(owner)),
  }
}

/**
 * Renders one component in Node and gives its HTML. The component can be a class component or a
 * template-only component (`template()` from '@ember/template-compiler/runtime').
 *
 * The render is not interactive: modifiers do not run, and there is no browser API. It uses
 * `renderComponent` from '@ember/renderer' (RFC 1099:
 * https://github.com/emberjs/rfcs/blob/main/text/1099-renderComponent.md) with a SimpleDOM
 * document, as the server renderer of Veneer does.
 */
export function renderToString(component: object, options: RenderToStringOptions = {}): string {
  const live = renderLive(component, options)
  try {
    return live.html()
  } finally {
    live.destroy()
  }
}
