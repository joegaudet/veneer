import { ConstantsImpl } from '@glimmer/program'
import { VERSION } from '@ember/version'

// A shim on private APIs of ember-source, pinned to 7.4.x. It gives each island root its island
// name in the debug render tree, which Ember Inspector shows. Without it, each island root is
// "{ROOT}", also for a class component:
//
// - `renderComponent` of '@ember/renderer' renders a root with `renderInvocation` of
//   @glimmer/runtime, which calls `vm.constants.component(definition, owner, undefined,
//   '{ROOT}')` (ember-source 7.4.2, dist/dev/packages/shared-chunks/render-Dsk6Ufqq.js,
//   line 1999, and dist/prod/packages/shared-chunks/render-C_iak8Db.js, line 1907).
// - `ConstantsImpl.component` of '@glimmer/program' makes one definition for each component in
//   a renderer. It sets `debugName` only when it makes the definition
//   (dist/dev/packages/@glimmer/program/index.js, lines 107-145).
// - The debug render tree gives `definition.resolvedName ?? definition.debugName ??
//   manager.getDebugName(definition.state)`: "{ROOT}" wins over the name of the class
//   (`getDebugName` in dist/dev/packages/shared-chunks/arguments-LEaMCStR.js, lines 327-329).
// - All the islands of a `bootIslands` call share one renderer. Thus a `<Card />` in a different
//   island is "{ROOT}" too, when `Card` is also an island.
//
// While `bootIslands` renders, the shim changes the debug name "{ROOT}" of each island component
// to its island name. Then it puts back the method of `ConstantsImpl`, also after an error. The
// render is synchronous: a root that Ember renders later (a `bootIslands` call in a render)
// keeps "{ROOT}". On a different version of ember-source, the shim does nothing.
//
// We know of no RFC or PR that changes the root name: the main branch of emberjs/ember.js
// (4c31bb5e, 2026-12-05) has '{ROOT}' in packages/@glimmer/runtime/lib/render.ts, line 89. Test the shim
// again before a change of the version (packages/ember/tests/islands.test.ts and
// islands-version.test.ts).

/** The versions of ember-source that the island name shim supports: 7.4.x. */
const ISLAND_NAME_EMBER_VERSIONS = /^7\.4\.\d+(?:[-+].*)?$/

const ROOT = '{ROOT}'

/**
 * Calls `render`. While it runs, a root of `renderComponent` with a component of `names` gets
 * the name in `names` in the debug render tree, not "{ROOT}".
 */
export function withIslandNames<T>(names: ReadonlyMap<object, string>, render: () => T): T {
  const prototype = ConstantsImpl.prototype
  const descriptor = Object.getOwnPropertyDescriptor(prototype, 'component')
  const component: unknown = descriptor?.value
  if (!descriptor || typeof component !== 'function' || !ISLAND_NAME_EMBER_VERSIONS.test(VERSION))
    return render()
  Object.defineProperty(prototype, 'component', {
    ...descriptor,
    value(
      this: ConstantsImpl,
      state: object,
      owner: object,
      isOptional?: boolean,
      debugName?: string,
    ): unknown {
      const name = debugName === ROOT ? (names.get(state) ?? debugName) : debugName
      return Reflect.apply(component, this, [state, owner, isOptional, name])
    },
  })
  try {
    return render()
  } finally {
    Object.defineProperty(prototype, 'component', descriptor)
  }
}
