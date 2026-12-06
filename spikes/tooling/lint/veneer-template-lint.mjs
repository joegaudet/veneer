// A prototype of the ember-template-lint part of `@veneer-ts/template-lint`.
//
// ember-template-lint 7.9.4 has no parser or preprocessor hook: it parses each template with the
// `parse` of its bundled ember-template-recast (`_verifyTemplate` in
// node_modules/ember-template-lint/lib/linter.js), and a plugin gives only rules and configs
// (upstream/ember-template-lint/docs/plugins.md). Its Node API is `linter.verify({ source,
// filePath })` (upstream/ember-template-lint/docs/node-api.md). Thus this prototype rewrites the
// source first, calls `verify`, and moves each result back to the source.
import { transformModule, mapper, LiteralError } from '../shared/veneer-map.mjs'

function lineStarts(text) {
  const starts = [0]
  for (let i = 0; i < text.length; i += 1) if (text[i] === '\n') starts.push(i + 1)
  return starts
}
function position(starts, offset) {
  let line = 0
  while (line + 1 < starts.length && starts[line + 1] <= offset) line += 1
  return { line: line + 1, column: offset - starts[line] }
}

export async function verify(linter, { source, filePath }) {
  let result
  try {
    result = transformModule(source, filePath)
  } catch (error) {
    if (!(error instanceof LiteralError)) throw error
    // A Veneer syntax error: one fatal result at its line and column, as a parse error.
    return [
      {
        rule: 'veneer-literals',
        severity: 2,
        fatal: true,
        message: error.reason ?? error.message,
        filePath,
        line: error.line,
        column: error.column - 1,
        source: source.split('\n')[error.line - 1],
      },
    ]
  }
  if (!result.changed) return linter.verify({ source, filePath })
  const veneer = mapper(source, result.code, result.map)
  const codeStarts = lineStarts(result.code)
  const sourceStarts = lineStarts(source)
  const results = await linter.verify({ source: result.code, filePath })
  return results.map(r => mapResult(r)).filter(r => !isArtifact(r, source))

  function mapResult(r) {
    if (typeof r.line !== 'number' || typeof r.column !== 'number') return r
    // ember-template-lint gives `line` from 1 and `column` from 0.
    const start = veneer.toSourceStart(codeStarts[r.line - 1] + r.column)
    const mapped = { ...r, ...position(sourceStarts, start) }
    if (typeof r.endLine === 'number' && typeof r.endColumn === 'number') {
      const end = veneer.toSourceEnd(codeStarts[r.endLine - 1] + r.endColumn)
      const { line, column } = position(sourceStarts, end)
      mapped.endLine = line
      mapped.endColumn = column
      mapped.source = source.slice(start, end)
    }
    // A fix applies to the rewrite, not to the source.
    delete mapped.fix
    delete mapped.isFixable
    return mapped
  }
}

/**
 * A result that the rewrite makes, not the source: `{{this.#name}}` becomes
 * `{{(__veneer_private_name this)}}`, and `no-unnecessary-curly-parens` reports the parentheses.
 */
function isArtifact(result, source) {
  return (
    result.rule === 'no-unnecessary-curly-parens' &&
    typeof result.source === 'string' &&
    /^\{\{~?\s*[\w$@.]*\.#/.test(result.source)
  )
}
