import { Window } from 'happy-dom'

/** A browser page for a test: happy-dom with the globals that Ember reads in the browser. */
export interface Page {
  window: Window
  document: Document
  /** Restores the globals of Node and closes the page. */
  close(): Promise<void>
}

/**
 * Opens a happy-dom page with `html` in the body, and sets the globals `window`, `document`,
 * `location`, `Element`, `Node` and `FormData` for the test. `renderComponent` reads `document` and
 * `Element`. The refresh of the props reads `location`.
 */
export function openPage(html = ''): Page {
  const window = new Window({ url: 'http://localhost/' })
  const document = window.document as unknown as Document
  document.body.innerHTML = html
  const values: Record<string, unknown> = {
    window,
    document,
    location: window.location,
    Element: window.Element,
    Node: window.Node,
    FormData: window.FormData,
  }
  const saved = Object.keys(values).map(
    name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  )
  for (const [name, value] of Object.entries(values))
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })
  return {
    window,
    document,
    async close() {
      for (const [name, descriptor] of saved)
        if (descriptor) Object.defineProperty(globalThis, name, descriptor)
        else Reflect.deleteProperty(globalThis, name)
      await window.happyDOM.close()
    },
  }
}
