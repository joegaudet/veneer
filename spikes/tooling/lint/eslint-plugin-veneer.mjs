// A prototype of the ESLint part of `@veneer-ts/template-lint`: an ESLint processor
// (https://eslint.org/docs/latest/extend/custom-processors). ESLint lints the code block that
// `preprocess` gives, and `postprocess` moves each message back to the source.
//
// A string block keeps the file name and the config of the file (`typeof block === "string"` in
// node_modules/eslint/lib/services/processor-service.js and lib/linter/linter.js), so
// ember-eslint-parser and the `ember/template-*` rules of eslint-plugin-ember run on the rewrite.
// The postprocess step also runs the `noop` processor of ember-eslint-parser, which the
// eslint-plugin-ember configs for .gjs/.gts set (`processor: 'ember/noop'` in
// node_modules/eslint-plugin-ember/lib/recommended.mjs).
import noop from 'ember-eslint-parser/noop'
import { transformModule, mapper, LiteralError } from '../shared/veneer-map.mjs'

const files = new Map()

function lineStarts(text) {
  const starts = [0]
  for (let i = 0; i < text.length; i += 1) if (text[i] === '\n') starts.push(i + 1)
  return starts
}
function position(starts, offset) {
  let line = 0
  while (line + 1 < starts.length && starts[line + 1] <= offset) line += 1
  return { line: line + 1, column: offset - starts[line] + 1 }
}

/**
 * A message that the rewrite of a private name makes, not the source. `{{this.#name}}` becomes
 * `{{(__veneer_private_name this)}}`, and the accessor is a module `let` that a static block sets:
 * - `ember/template-no-let-reference` reports the `let`;
 * - `ember/template-no-unnecessary-curly-parens` reports the parentheses.
 */
function isArtifact(message, sourceAtMessage) {
  if (message.ruleId === 'ember/template-no-let-reference') return /^[\w$@.]*\.#/.test(sourceAtMessage)
  if (message.ruleId === 'ember/template-no-unnecessary-curly-parens') return /^\{\{~?\s*[\w$@.]*\.#/.test(sourceAtMessage)
  return false
}

export const processor = {
  meta: { name: 'veneer', version: '0.0.0' },
  preprocess(text, filename) {
    let result
    try {
      result = transformModule(text, filename)
    } catch (error) {
      if (!(error instanceof LiteralError)) throw error
      files.set(filename, { error })
      return [text]
    }
    if (!result.changed) {
      files.delete(filename)
      return [text]
    }
    files.set(filename, {
      source: text,
      code: result.code,
      veneer: mapper(text, result.code, result.map),
      codeStarts: lineStarts(result.code),
      sourceStarts: lineStarts(text),
    })
    return [result.code]
  },
  postprocess(messageLists, filename) {
    const state = files.get(filename)
    files.delete(filename)
    let messages = messageLists.flat()
    if (state?.error) {
      // The stock parser fails on the other Veneer forms too. Show only the Veneer error.
      const { error } = state
      messages = [{ ruleId: null, fatal: true, severity: 2, message: `Veneer: ${error.reason ?? error.message}`, line: error.line, column: error.column }]
    } else if (state) {
      const { veneer, codeStarts, sourceStarts, source } = state
      messages = messages.map(m => {
        const mapped = { ...m }
        if (typeof m.line === 'number') {
          const start = veneer.toSourceStart(codeStarts[m.line - 1] + (m.column ?? 1) - 1)
          Object.assign(mapped, position(sourceStarts, start))
          if (typeof m.endLine === 'number') {
            const end = veneer.toSourceEnd(codeStarts[m.endLine - 1] + (m.endColumn ?? 1) - 1)
            const p = position(sourceStarts, end)
            mapped.endLine = p.line
            mapped.endColumn = p.column
          }
        }
        // Keep a fix only when it changes text that the rewrite does not change.
        if (m.fix) {
          const [from, to] = m.fix.range
          if (veneer.isSame(from, Math.max(from + 1, to))) {
            const start = veneer.toSourceStart(from)
            mapped.fix = { range: [start, start + (to - from)], text: m.fix.text }
          } else delete mapped.fix
        }
        delete mapped.suggestions
        return mapped
      }).filter(m => !isArtifact(m, source.slice(sourceStarts[m.line - 1] + m.column - 1)))
    }
    return noop.postprocess([messages], filename)
  },
  supportsAutofix: true,
}

export default { meta: processor.meta, processors: { veneer: processor } }
