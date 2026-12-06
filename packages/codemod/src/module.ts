// The rewrite of one file: a .hbs template, or a .gjs or .gts module with <template> tags.
import { Preprocessor } from 'content-tag'
import { LiteralError, transformModule, type LiteralKind } from '@veneer-ts/compiler'
import { applyChanges, applyEdits, type Change, type Edit } from './changes.js'
import { codeOnly, namedImports, occurrences, removeSpecifiers } from './script.js'
import {
  HELPERS,
  locator,
  rewriteTemplate,
  TemplateParseError,
  type Helper,
  type Kind,
  type Skipped,
} from './template.js'

export interface ModuleOptions {
  /** The helpers to rewrite. The default is `array` and `hash`. */
  helpers?: ReadonlySet<Kind>
  /**
   * Removes `array` and `hash` from an import from '@ember/helper' when no use of the helper
   * stays. Set it only for ember-source 7.1 and later: in these versions `array` and `hash` are
   * keywords in strict mode (ember.js #21334 and #21336, CHANGELOG of v7.1.0:
   * https://github.com/emberjs/ember.js/blob/v7.4.2/CHANGELOG.md, and
   * node_modules/ember-source/dist/dev/packages/@ember/template-compiler/lib/plugins/
   * auto-import-builtins.js). The default is `false`.
   */
  removeImports?: boolean
}

export type ModuleResult =
  | {
      status: 'rewritten'
      code: string
      /** The number of calls that changed. */
      rewritten: number
      /**
       * The differences between the source and the Veneer build of `code`, at offsets of the
       * source. The test that `veneer adopt` writes for the file applies them.
       */
      changes: Change[]
      skipped: Skipped[]
      /** The helpers with an import from '@ember/helper' that the rewrite removed. */
      removedImports: Helper[]
    }
  | { status: 'unchanged'; skipped: Skipped[] }
  /**
   * The Veneer build changes the file already: it has Veneer syntax at this place (a literal, a
   * template string or a private name).
   */
  | { status: 'has-literals'; kind: LiteralKind; line: number; column: number }
  | { status: 'error'; message: string }

let preprocessor: Preprocessor | undefined

/** Rewrites the `(array)` and `(hash)` calls of a template file. */
export function rewriteModule(
  source: string,
  filename: string,
  options: ModuleOptions = {},
): ModuleResult {
  const kind = /\.(hbs|gjs|gts)$/.exec(filename)?.[1]
  if (!kind) return { status: 'unchanged', skipped: [] }
  try {
    const before = transformModule(source, filename)
    if (before.changed) {
      const first = before.literals[0] ?? { kind: 'array', line: 1, column: 1 }
      return { status: 'has-literals', kind: first.kind, line: first.line, column: first.column }
    }
  } catch (error) {
    // A LiteralError, or a module that content-tag cannot parse.
    const message = error instanceof LiteralError ? error.message : String(error)
    return { status: 'error', message: `the Veneer compiler stops at this file: ${message}` }
  }
  const result =
    kind === 'hbs' ? rewriteHbs(source, options) : rewriteStrict(source, filename, options)
  if (result.status !== 'rewritten') return result
  // The check of the test that `veneer adopt` writes, before the file changes.
  let build: string
  try {
    build = transformModule(result.code, filename).code
  } catch (error) {
    return { status: 'error', message: `the Veneer build of the rewrite fails: ${String(error)}` }
  }
  if (build !== applyChanges(source, result.changes)) {
    return { status: 'error', message: 'the Veneer build of the rewrite is not the source' }
  }
  return result
}

function rewriteHbs(source: string, options: ModuleOptions): ModuleResult {
  let template
  try {
    template = rewriteTemplate(source, { helpers: options.helpers ?? new Set(HELPERS) })
  } catch (error) {
    if (error instanceof TemplateParseError) {
      return { status: 'error', message: `Glimmer cannot parse the template: ${error.message}` }
    }
    throw error
  }
  if (template.rewritten === 0) return { status: 'unchanged', skipped: template.skipped }
  return {
    status: 'rewritten',
    code: template.code,
    rewritten: template.rewritten,
    changes: template.padding.map(offset => ({ offset, remove: '', insert: ' ' })),
    skipped: template.skipped,
    removedImports: [],
  }
}

function rewriteStrict(source: string, filename: string, options: ModuleOptions): ModuleResult {
  let parsed
  try {
    preprocessor ??= new Preprocessor()
    parsed = preprocessor.parse(source, { filename })
  } catch (error) {
    return { status: 'error', message: `content-tag cannot parse the module: ${String(error)}` }
  }
  if (parsed.length === 0) return { status: 'unchanged', skipped: [] }
  // The JavaScript of the module, with spaces in place of each <template>.
  let script = source
  for (const { range } of parsed) {
    const start = range.startUtf16Codepoint
    const end = range.endUtf16Codepoint
    script =
      script.slice(0, start) + source.slice(start, end).replace(/[^\n]/g, ' ') + script.slice(end)
  }
  const code = codeOnly(script)
  const helperImports = namedImports(source, code).filter(
    statement => statement.from === '@ember/helper',
  )
  // A helper that the module imports from '@ember/helper' with its own name is the helper. Any
  // other use of the name in the JavaScript can bind it to a different value.
  const imported = new Set<Kind>()
  const specifierStarts = new Set<number>()
  for (const statement of helperImports) {
    for (const specifier of statement.specifiers) {
      const name = specifier.text
      if (name === 'array' || name === 'hash' || name === 'concat') {
        imported.add(name)
        specifierStarts.add(specifier.start)
      }
    }
  }
  const usesInScript = new Map<Helper, number>()
  const shadowed = new Set<string>()
  for (const helper of HELPERS) {
    const uses = occurrences(code, helper).filter(offset => !specifierStarts.has(offset)).length
    usesInScript.set(helper, uses)
    if (!imported.has(helper) && uses > 0) shadowed.add(helper)
  }
  // ember-source 7.4.2 has no concat keyword in strict mode, so a template string needs the
  // import of concat. The Veneer compiler adds the import when the module does not have it,
  // and the Veneer build is then not the source. A concat call changes only with the import, and
  // the import stays.
  if (!imported.has('concat')) shadowed.add('concat')

  const position = locator(source)
  const edits: Edit[] = []
  const changes: Change[] = []
  const skipped: Skipped[] = []
  const references: Record<Helper, number> = { array: 0, hash: 0 }
  const rewrittenByHelper: Record<Helper, number> = { array: 0, hash: 0 }
  let rewritten = 0
  for (const { contentRange } of parsed) {
    const start = contentRange.startUtf16Codepoint
    const end = contentRange.endUtf16Codepoint
    const text = source.slice(start, end)
    const at = position(start)
    let template
    try {
      template = rewriteTemplate(text, {
        helpers: options.helpers ?? new Set(HELPERS),
        shadowed,
      })
    } catch (error) {
      if (error instanceof TemplateParseError) {
        return {
          status: 'error',
          message: `Glimmer cannot parse the template at line ${at.line}: ${error.message}`,
        }
      }
      throw error
    }
    for (const skip of template.skipped) {
      skipped.push({
        ...skip,
        line: at.line + skip.line - 1,
        column: skip.line === 1 ? at.column + skip.column - 1 : skip.column,
      })
    }
    for (const helper of HELPERS) references[helper] += template.references[helper]
    if (template.rewritten === 0) continue
    rewritten += template.rewritten
    for (const helper of HELPERS) rewrittenByHelper[helper] += template.rewrittenBy[helper]
    edits.push({ start, end, text: template.code })
    for (const offset of template.padding) {
      changes.push({ offset: start + offset, remove: '', insert: ' ' })
    }
  }
  if (rewritten === 0) return { status: 'unchanged', skipped }

  const removedImports: Helper[] = []
  if (options.removeImports) {
    const remove = new Set<Helper>(
      HELPERS.filter(
        helper =>
          imported.has(helper) &&
          rewrittenByHelper[helper] > 0 &&
          references[helper] === 0 &&
          usesInScript.get(helper) === 0,
      ),
    )
    for (const statement of helperImports) {
      const importEdits = removeSpecifiers(source, statement, remove)
      if (!importEdits) continue
      for (const edit of importEdits) {
        edits.push(edit)
        changes.push({
          offset: edit.start,
          remove: source.slice(edit.start, edit.end),
          insert: edit.text,
        })
      }
      for (const specifier of statement.specifiers) {
        const name = specifier.text
        if ((name === 'array' || name === 'hash') && remove.has(name) && importEdits.length > 0) {
          if (!removedImports.includes(name)) removedImports.push(name)
        }
      }
    }
  }
  return {
    status: 'rewritten',
    code: applyEdits(source, edits),
    rewritten,
    changes: changes.sort((a, b) => a.offset - b.offset),
    skipped: skipped.sort((a, b) => a.line - b.line || a.column - b.column),
    removedImports: HELPERS.filter(helper => removedImports.includes(helper)),
  }
}
