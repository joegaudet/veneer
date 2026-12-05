/**
 * The bare module names that ember-source serves. A bundler (Embroider and Vite) maps them to
 * ember-source; Node and Vitest need this table to do the same. `@glimmer/component` is a
 * package of its own, so it stays out.
 */
const IN_EMBER_SOURCE =
  /^(?:@ember\/|@glimmer\/(?!component(?:\/|$))|@simple-dom\/|ember-template-compiler(?:\/|$)|rsvp$|backburner\.js$|router_js$|route-recognizer$|dag-map$)/

/** True when ember-source serves `specifier`. */
export const isEmberSourceName = (specifier: string): boolean => IN_EMBER_SOURCE.test(specifier)

/**
 * The paths in ember-source to try for `specifier`, in order: a folder with an `index.js`, then a
 * file. `@ember/application` gives `ember-source/@ember/application/index.js`, then
 * `ember-source/@ember/application.js`.
 */
export const emberSourceCandidates = (specifier: string): string[] =>
  isEmberSourceName(specifier)
    ? [`ember-source/${specifier}/index.js`, `ember-source/${specifier}.js`]
    : []
