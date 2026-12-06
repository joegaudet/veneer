import { Preprocessor } from 'content-tag'
import {
  applyEdits,
  isHelperName,
  locator,
  Scanner,
  type Edit,
  type HelperName,
  type LiteralKind,
  type Position,
} from './scan.js'
import { sourceMap, type SourceMap } from './source-map.js'

export interface TransformOptions {
  /**
   * Adds `import { array, hash } from '@ember/helper'` (only the helpers that the literals use,
   * and not the helpers that the module imports) to a .gjs or .gts module. ember-source 7.4.2
   * has "array" and "hash" as keywords in strict mode, so it does not need the import. An
   * older Ember can need it. The default is `false`.
   *
   * The `concat` helper of a template string is not a keyword in ember-source 7.4.2, so the
   * transform always imports it when a template needs it.
   */
  importHelpers?: boolean
}

/**
 * The helpers that ember-source 7.4.2 has as keywords in strict mode, from `keywordNames` in
 * node_modules/ember-source/dist/dev/packages/@ember/template-compiler/lib/plugins/
 * auto-import-builtins.js. "concat" is not one of them.
 */
const STRICT_KEYWORDS: ReadonlySet<HelperName> = new Set(['array', 'hash'])

/** A literal that is not in a different literal. */
export interface LiteralLocation extends Position {
  kind: LiteralKind
}

export interface TransformResult {
  code: string
  /** `true` when the code is not the same as the source. */
  changed: boolean
  /** The source map of the change, or `null` when there is no change. */
  map: SourceMap | null
  /** Each literal that is not in a different literal, in the order of the source. */
  literals: LiteralLocation[]
}

/**
 * Rewrites the array literals, the object literals and the template strings in the template text
 * of a template: `[a, b]` becomes `(array a b)`, `{ a: 1 }` becomes `(hash a=1)` and
 * `` `a ${b}` `` becomes `(concat "a " b)`. The newlines do not change. Throws a `LiteralError`
 * for a literal that cannot become a helper call. In strict mode, `concat` must be in scope: this
 * function adds no import (`transformModule` does).
 */
export function rewriteLiterals(template: string): string {
  const scanner = new Scanner(template)
  scanner.template(0, template.length)
  return applyEdits(template, scanner.edits)
}

let preprocessor: Preprocessor | undefined

/**
 * Rewrites the literals in a module. In a .gjs or .gts module, only the text in each
 * `<template>` changes. A .hbs module is all template text. Other modules do not change. A
 * query after the file name (`?import`) does not change the kind of module.
 */
export function transformModule(
  source: string,
  filename: string,
  options: TransformOptions = {},
): TransformResult {
  const path = filename.split('?')[0] ?? filename
  const unchanged = { code: source, changed: false, map: null, literals: [] }
  const scanner = new Scanner(source, path)
  if (/\.hbs$/.test(path)) {
    scanner.template(0, source.length)
  } else if (/\.g[jt]s$/.test(path)) {
    if (!source.includes('<template')) return unchanged
    preprocessor ??= new Preprocessor()
    const ranges = preprocessor.parse(source, { filename: path }).map(parsed => ({
      start: parsed.contentRange.startUtf16Codepoint,
      end: parsed.contentRange.endUtf16Codepoint,
    }))
    for (const range of ranges) scanner.template(range.start, range.end)
    if (scanner.used.size > 0) {
      const helpers = moduleHelpers(source, ranges, scanner)
      const missing = (['array', 'concat', 'hash'] as const).filter(
        helper =>
          scanner.used.has(helper) &&
          !helpers.has(helper) &&
          (options.importHelpers || !STRICT_KEYWORDS.has(helper)),
      )
      if (missing.length > 0) {
        const text = `import { ${missing.join(', ')} } from '@ember/helper';`
        scanner.edits.unshift({ start: importPoint(source), end: importPoint(source), text })
      }
    }
  } else {
    return unchanged
  }
  if (scanner.edits.length === 0) return unchanged
  const edits: Edit[] = [...scanner.edits].sort((a, b) => a.start - b.start)
  const position = locator(source)
  return {
    code: applyEdits(source, edits),
    changed: true,
    map: sourceMap(source, edits, path),
    literals: scanner.literals.map(literal => ({
      kind: literal.kind,
      ...position(literal.offset),
    })),
  }
}

interface Binding {
  local: string
  imported: string
  from: string | undefined
  offset: number
}

/**
 * Gives the helpers that the module imports from '@ember/helper' with their own names. Stops
 * when a different local name "array", "hash" or "concat" hides a helper that a literal needs:
 * in strict mode a local name comes before the keyword (`hasLocal` in auto-import-builtins.js of
 * ember-source 7.4.2,
 * https://github.com/emberjs/ember.js/blob/v7.4.2/packages/%40ember/template-compiler/lib/plugins/auto-import-builtins.ts),
 * and the template uses a local name before the import that the transform adds.
 * The check reads the imports and the declarations at the start of a line. It is not a parser.
 */
function moduleHelpers(
  source: string,
  ranges: { start: number; end: number }[],
  scanner: Scanner,
): Set<HelperName> {
  // The JavaScript of the module, with spaces in place of the template text.
  let script = source
  for (const { start, end } of ranges) {
    script =
      script.slice(0, start) + source.slice(start, end).replace(/[^\n]/g, ' ') + script.slice(end)
  }
  const helpers = new Set<HelperName>()
  for (const binding of bindings(script)) {
    const helper = binding.local
    if (!isHelperName(helper) || !scanner.used.has(helper)) continue
    if (binding.from === '@ember/helper' && binding.imported === helper) {
      helpers.add(helper)
      continue
    }
    const literal = helper === 'concat' ? 'template string' : 'literal'
    scanner.fail(
      binding.offset,
      `The local name "${helper}" hides the ${helper} helper that a ${literal} in a template needs. Rename the local name.`,
    )
  }
  return helpers
}

function* bindings(script: string): Generator<Binding> {
  const imports = /\bimport\s+(?!type\s)([^'";]*?)\s*\bfrom\s*(['"])([^'"]*)\2/g
  for (let match = imports.exec(script); match; match = imports.exec(script)) {
    const clause = match[1]!
    const from = match[3]!
    const clauseStart = match.index + match[0].indexOf(clause)
    const braces = /\{([^}]*)\}/.exec(clause)
    const head = /^([\w$]+)/.exec(clause)
    if (head) yield { local: head[1]!, imported: 'default', from, offset: clauseStart }
    const namespace = /\*\s*as\s+([\w$]+)/.exec(clause)
    if (namespace) {
      const offset = clauseStart + namespace.index + namespace[0].length - namespace[1]!.length
      yield { local: namespace[1]!, imported: '*', from, offset }
    }
    if (!braces) continue
    let offset = clauseStart + braces.index + 1
    for (const part of braces[1]!.split(',')) {
      const spec = /^(\s*)(type\s+)?([\w$]+)(?:\s+as\s+([\w$]+))?\s*$/.exec(part)
      if (spec && !spec[2]) {
        const local = spec[4] ?? spec[3]!
        const at = spec[4] ? part.lastIndexOf(spec[4]) : spec[1]!.length
        yield { local, imported: spec[3]!, from, offset: offset + at }
      }
      offset += part.length + 1
    }
  }
  const declarations =
    /^(?:export\s+)?(?:(?:const|let|var|class)\s+|(?:async\s+)?function(?:\s*\*\s*|\s+))(array|hash|concat)(?![\w$])/gm
  for (let match = declarations.exec(script); match; match = declarations.exec(script)) {
    const local = match[1]!
    const offset = match.index + match[0].length - local.length
    yield { local, imported: local, from: undefined, offset }
  }
}

/** The offset after the hashbang and the comments at the start of a module. */
function importPoint(source: string): number {
  let at = source.startsWith('#!') ? source.indexOf('\n') + 1 || source.length : 0
  for (;;) {
    while (at < source.length && /\s/.test(source[at]!)) at += 1
    if (source.startsWith('//', at)) {
      const end = source.indexOf('\n', at)
      at = end === -1 ? source.length : end
    } else if (source.startsWith('/*', at)) {
      const end = source.indexOf('*/', at + 2)
      at = end === -1 ? source.length : end + 2
    } else {
      return at
    }
  }
}
