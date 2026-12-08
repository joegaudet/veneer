// The "Veneer | Stock Ember" toggle of each code example (plan: ~/dev/workbench-dogfood-plan.md,
// Phase 5). scripts/site-highlight.mjs writes the two variants of each block. One choice applies
// on all ember-workbench.dev sites: localStorage keeps it under `workbench:code-variant`. The
// default is Veneer. Load this script in the head without `defer`, so the page shows the chosen
// variant from the first paint.
;(() => {
  const KEY = 'workbench:code-variant'
  const root = document.documentElement
  const read = () => {
    try {
      return localStorage.getItem(KEY)
    } catch {
      return null // Storage that the browser blocks.
    }
  }
  const show = name => {
    const variant = name === 'stock' ? 'stock' : 'veneer'
    root.dataset.codeVariant = variant
    for (const button of document.querySelectorAll('button[data-code-variant]')) {
      button.setAttribute('aria-pressed', String(button.dataset.codeVariant === variant))
    }
  }

  show(read())
  document.addEventListener('DOMContentLoaded', () => show(read() ?? root.dataset.codeVariant))
  document.addEventListener('click', event => {
    const button = event.target.closest?.('button[data-code-variant]')
    if (!button) return
    try {
      localStorage.setItem(KEY, button.dataset.codeVariant)
    } catch {
      // Storage that the browser blocks: the choice stays for this page only.
    }
    show(button.dataset.codeVariant)
  })
  // A choice on another tab or another Workbench site.
  addEventListener('storage', event => {
    if (event.key === KEY) show(event.newValue)
  })
})()
