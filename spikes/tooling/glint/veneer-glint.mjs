// A prototype of `@veneer-ts/glint`: Glint type-checks the Veneer rewrite of each .gts/.gjs
// file, and each diagnostic, hover and definition maps back to the Veneer source.
//
// Glint 2 (@glint/ember-tsc 1.14.5) has no public hook for a source transform:
// - `GlintEnvironment.load` always uses the built-in ember-template-imports environment
//   (node_modules/@glint/ember-tsc/lib/config/environment.js, `load`), and
//   `GlintTemplateConfig` "is internal compiler configuration rather than a user-facing extension
//   point" (lib/config/types.d.cts).
// - `ember-tsc` gives Volar one language plugin (lib/cli/run-volar-tsc.js, `runTsc(..., () =>
//   [gtsLanguagePlugin])`), and so does the tsserver plugin
//   (@glint/tsserver-plugin/lib/typescript-server-plugin.js, `languagePlugins: [gtsLanguagePlugin]`).
//
// Each of these paths makes a `VirtualGtsCode` (lib/volar/gts-virtual-code.js), and the class
// is exported (`@glint/ember-tsc` index, and the `./*` export of its package.json). Thus this
// prototype wraps `VirtualGtsCode.prototype.update`:
// 1. It rewrites the source with `transformModule` of @veneer-ts/compiler.
// 2. It gives the rewrite to the stock `update`, so Glint makes its TypeScript from the rewrite.
// 3. It puts the source back as the root snapshot, and moves each Volar mapping
//    (`{ sourceOffsets, generatedOffsets, lengths, generatedLengths?, data }`,
//    node_modules/@volar/source-map/lib/sourceMap.d.ts) from the rewrite to the source.

import { createRequire } from 'node:module'
import { transformModule, mapper, LiteralError } from '../shared/veneer-map.mjs'

/**
 * The Veneer rewrite for Glint. Glint renames each template name that starts with `__` to
 * `____name` (`makeJSSafe` in lib/transform/template/template-to-typescript.js), so it cannot find
 * the accessor `__veneer_private_<name>` of a private name. The prototype gives the accessor a
 * name of the same length, so the source map stays correct.
 */
function rewriteForGlint(source, filename) {
  const result = transformModule(source, filename)
  if (!result.changed) return null
  const code = result.code.replaceAll('__veneer_private_', 'veneer_private___')
  return { code, ...mapper(source, code, result.map) }
}

/** A TypeScript script snapshot of a string (as lib/volar/script-snapshot.js of Glint). */
class ScriptSnapshot {
  constructor(text) {
    this.text = text
  }
  getChangeRange() {
    return undefined
  }
  getLength() {
    return this.text.length
  }
  getText(start, end) {
    return this.text.slice(start, end)
  }
}

/** Wraps the `VirtualGtsCode` class of one loaded copy of @glint/ember-tsc. */
export function installVeneer(VirtualGtsCode) {
  if (VirtualGtsCode.prototype.__veneer) return
  const stockUpdate = VirtualGtsCode.prototype.update
  VirtualGtsCode.prototype.__veneer = true
  VirtualGtsCode.prototype.update = function update(snapshot) {
    const source = snapshot.getText(0, snapshot.getLength())
    const js = this.languageId === 'glimmer-js' || this.languageId === 'javascript.glimmer'
    let veneer = null
    let literalError = null
    try {
      veneer = rewriteForGlint(source, js ? 'root.gjs' : 'root.gts')
    } catch (error) {
      if (!(error instanceof LiteralError)) throw error
      literalError = error
    }
    if (!veneer) {
      stockUpdate.call(this, snapshot)
      if (literalError) reportLiteralError(this, source, literalError)
      return
    }
    stockUpdate.call(this, new ScriptSnapshot(veneer.code))
    this.snapshot = snapshot
    this.veneer = veneer
    this.mappings[0] = { ...this.mappings[0], lengths: [source.length] }
    this.embeddedCodes = this.embeddedCodes.map(code => {
      if (code.languageId === 'html') {
        // The HTML embedded code of a <template>: give it the source text of the template.
        const [mapping] = code.mappings
        const start = veneer.toSourceStart(mapping.sourceOffsets[0])
        const end = veneer.toSourceEnd(mapping.sourceOffsets[0] + mapping.lengths[0])
        return {
          ...code,
          snapshot: new ScriptSnapshot(source.slice(start, end)),
          mappings: [{ ...mapping, sourceOffsets: [start], lengths: [end - start] }],
        }
      }
      return { ...code, mappings: remap(code.mappings, veneer) }
    })
    const module = this.transformedModule
    if (module) {
      // Glint reports its own transform errors (a Glimmer parse error) at source offsets.
      for (const error of module.errors) {
        error.location = {
          start: veneer.toSourceStart(error.location.start) ?? 0,
          end: veneer.toSourceEnd(error.location.end) ?? 0,
        }
      }
    }
  }
}

/**
 * Moves each mapping from the rewrite to the source. A mapping on text that does not change keeps
 * its lengths: hover, completion and definition work there. A mapping that covers a change (for
 * example `array "a" "b"` for `["a", "b"]`) maps to the full source range of the change, with only
 * `verification`, as Glint does for its own wide mappings (`pushWide` in
 * lib/transform/template/transformed-module.js).
 */
function remap(mappings, veneer) {
  const result = []
  for (const mapping of mappings) {
    for (let i = 0; i < mapping.sourceOffsets.length; i += 1) {
      const start = mapping.sourceOffsets[i]
      const length = mapping.lengths[i]
      const generatedLength = mapping.generatedLengths?.[i] ?? length
      const sourceStart = veneer.toSourceStart(start)
      const sourceEnd = veneer.toSourceEnd(start + length)
      if (sourceStart === undefined || sourceEnd === undefined || sourceEnd < sourceStart) continue
      const exact = length === generatedLength && veneer.isSame(start, start + length)
      if (exact) {
        result.push({
          sourceOffsets: [sourceStart],
          generatedOffsets: [mapping.generatedOffsets[i]],
          lengths: [length],
          data: mapping.data,
        })
        continue
      }
      if (length === generatedLength) {
        // A 1:1 mapping (for example the script of the module, around the import and the static
        // block that the rewrite adds): keep each part that does not change with all its features.
        for (const seg of veneer.segments) {
          const from = Math.max(start, seg.g)
          const to = Math.min(start + length, seg.g + seg.gLength)
          if (to <= from || !seg.same) continue
          result.push({
            sourceOffsets: [seg.s + (from - seg.g)],
            generatedOffsets: [mapping.generatedOffsets[i] + (from - start)],
            lengths: [to - from],
            data: mapping.data,
          })
        }
      }
      if (sourceEnd > sourceStart || length === 0) {
        result.push({
          sourceOffsets: [sourceStart],
          generatedOffsets: [mapping.generatedOffsets[i]],
          lengths: [sourceEnd - sourceStart],
          generatedLengths: [generatedLength],
          data: { verification: mapping.data?.verification ?? true },
        })
      }
      // Else: the mapping covers only text that the rewrite adds (an import or a static block).
      // Volar drops a diagnostic with no source range.
    }
  }
  // Volar searches the mappings with a binary search when `sourceOffsets` are in order
  // (node_modules/@volar/source-map/lib/translateOffset.js).
  return result.sort((a, b) => a.sourceOffsets[0] - b.sourceOffsets[0])
}

/** A literal that Veneer cannot rewrite: one error at its line and column, as for a parse error. */
function reportLiteralError(code, source, error) {
  const lines = source.split('\n')
  let start = 0
  for (let i = 0; i < error.line - 1; i += 1) start += lines[i].length + 1
  start += error.column - 1
  const module = code.transformedModule
  if (!module) return
  // The stock parser also fails on the other Veneer forms of the file. Show only the Veneer error.
  module.errors.length = 0
  module.errors.push({
    isContentTagError: true,
    message: `Veneer: ${error.reason ?? error.message}`,
    source: { filename: 'root.gts', contents: source },
    location: { start, end: start + 1 },
  })
  // Glint keeps the raw source and turns off `verification` for a content-tag error
  // (`toVolarMappings` in lib/transform/template/transformed-module.js). Do the same, so that the
  // false errors of the stock parser do not show.
  for (const embedded of code.embeddedCodes) {
    embedded.mappings = embedded.mappings.map(m => ({ ...m, data: { ...m.data, verification: false } }))
  }
}

/** Installs the wrapper on the copy of @glint/ember-tsc that `from` resolves. */
export async function installFrom(from) {
  const require = createRequire(from)
  const base = require.resolve('@glint/ember-tsc/package.json').replace(/package\.json$/, '')
  const { VirtualGtsCode } = await import(`${base}lib/volar/gts-virtual-code.js`)
  installVeneer(VirtualGtsCode)
}
