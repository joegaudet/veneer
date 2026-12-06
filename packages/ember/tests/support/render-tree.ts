import { captureRenderTree } from '@ember/debug'
import type Owner from '@ember/owner'

type Captured = ReturnType<typeof captureRenderTree>[number]

/** A component of the debug render tree: its name and its child components. */
export interface TreeNode {
  name: string
  children: TreeNode[]
}

/** A tree node for `toEqual`: `node('Card', node('Tag'))`. */
export const node = (name: string, ...children: TreeNode[]): TreeNode => ({ name, children })

const components = (nodes: readonly Captured[]): TreeNode[] =>
  nodes.flatMap(captured =>
    captured.type === 'component'
      ? [node(captured.name, ...components(captured.children))]
      : components(captured.children),
  )

/**
 * The components of the debug render tree, by name, as Ember Inspector shows them. The nodes of
 * the other types (`outlet`, `route-template`, `modifier` and `keyword`) are not in the result,
 * but their child components are.
 *
 * It reads the tree as Ember Inspector does:
 *
 * - Ember Inspector calls `captureRenderTree(owner)` of '@ember/debug' and shows `node.name`
 *   (ember-inspector f02d5209, packages/ember-debug/lib/ember.js, line 189, and
 *   packages/ember-debug/lib/render-tree.js, lines 346 and 585-696).
 * - In ember-source 7.4.2, `captureRenderTree` reads each renderer that has a live root: the
 *   renderer of each app, and the renderer of each owner of `renderComponent`. It does not use
 *   its argument (dist/dev/packages/shared-chunks/capture-render-tree-BVuL_Ttu.js).
 * - Each node comes from `DebugRenderTreeImpl.capture()` of @glimmer/runtime
 *   (dist/dev/packages/shared-chunks/arguments-LEaMCStR.js, lines 197-326).
 * - The dev build of ember-source always records the tree: `_DEBUG_RENDER_TREE` is `true`
 *   (dist/dev/packages/shared-chunks/env-g-kaAFLN.js, line 84). Vitest loads the dev build.
 */
export function componentTree(owner: Owner): TreeNode[] {
  return components(captureRenderTree(owner))
}
