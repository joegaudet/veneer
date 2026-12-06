// The scanner finds the array literals, the object literals and the template strings in Ember
// template text, and gives the edits that change them to `(array)`, `(hash)` and `(concat)`. The
// token rules follow the Handlebars lexer that ember-source 7.4.2 uses, in
// node_modules/ember-source/dist/dev/packages/shared-chunks/compiler-BHFFl-fv.js ("rules:" and
// "performAction" of the lexer):
// https://github.com/handlebars-lang/handlebars-parser/blob/master/src/handlebars.l
//
// An edit never adds or removes a newline, and the text of an edit has no newline, so each line
// of the result is the same line of the source.

/**
 * The kind of a literal: an array (it becomes `(array)`), an object (it becomes `(hash)`) or a
 * template string (it becomes `(concat)`, or a string when it has no `${}`).
 */
export type LiteralKind = 'array' | 'hash' | 'template'

/** A helper that the rewrite calls. */
export type HelperName = 'array' | 'hash' | 'concat'

/** A change to the source: the text at [start, end) becomes `text`. */
export interface Edit {
  start: number
  end: number
  text: string
}

/** A place in a source. Lines and columns start at 1. A column counts UTF-16 code units. */
export interface Position {
  line: number
  column: number
}

/** A literal that is not in a different literal, at the offset of its "[" or "{". */
export interface FoundLiteral {
  kind: LiteralKind
  offset: number
}

/** A literal that the rewrite cannot change to a helper call. */
export class LiteralError extends SyntaxError {
  override name = 'LiteralError'
  /** The problem, with no position. */
  readonly reason: string
  readonly line: number
  readonly column: number
  readonly filename: string | undefined

  constructor(reason: string, position: Position, filename?: string) {
    const where = `line ${position.line}, column ${position.column}`
    super(`${reason} (${filename ? `${filename}, ${where}` : where})`)
    this.reason = reason
    this.line = position.line
    this.column = position.column
    this.filename = filename
  }
}

/** Gives the line and the column of an offset in `source`. */
export function locator(source: string): (offset: number) => Position {
  const starts = [0]
  for (let i = source.indexOf('\n'); i !== -1; i = source.indexOf('\n', i + 1)) starts.push(i + 1)
  return offset => {
    let low = 0
    let high = starts.length - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (starts[middle]! <= offset) low = middle
      else high = middle - 1
    }
    return { line: low + 1, column: offset - starts[low]! + 1 }
  }
}

const isSpace = (char: string | undefined) => char !== undefined && /\s/.test(char)
// A character of a hash key: a character of a Handlebars ID, but not ":". The ID rule of the
// lexer is /[^\s!"#%-,\.\/;->@\[-\^`\{-~]+/.
const KEY_CHAR = /[^\s!"#%&'()*+,./:;<=>@[\\\]^`{|}~]/
// A character that ends a path, a number or a keyword in a literal. A backtick is not a character
// of a Handlebars ID, so it starts a template string.
const VALUE_END = /[\s,[\]{}()"'=|~:`]/
// After ".", "/" or "@", a "[" starts an escaped path segment (`this.[foo bar]`), not an array.
const isSegmentPrefix = (char: string | undefined) => char === '.' || char === '/' || char === '@'

/** The edits of the "(" and the ")" of a helper call. */
interface Call {
  open: Edit
  close: Edit
}

interface Literal {
  end: number
  /** The helper call, or undefined for a template string that becomes a string. */
  call: Call | undefined
}

export class Scanner {
  readonly edits: Edit[] = []
  /** The literals that are not in a different literal. */
  readonly literals: FoundLiteral[] = []
  /** The helpers that the literals of all the templates need. */
  readonly used = new Set<HelperName>()
  private inTemplate = new Set<HelperName>()
  private depth = 0
  /**
   * A `"` string of this template that a later quote changes: a string with no closing quote,
   * or a string that ends in `\"` only because no quote comes after it. A template string adds
   * quotes, so it cannot come after such a string.
   */
  private quote: { offset: number; reason: string } | undefined
  private position: ((offset: number) => Position) | undefined
  private readonly source: string
  private readonly filename: string | undefined

  constructor(source: string, filename?: string) {
    this.source = source
    this.filename = filename
  }

  fail(offset: number, reason: string): never {
    this.position ??= locator(this.source)
    throw new LiteralError(reason, this.position(offset), this.filename)
  }

  /** Finds the literals in the template text at [start, end) of the source. */
  template(start: number, end: number): void {
    const s = this.source
    this.inTemplate = new Set()
    this.quote = undefined
    let at = start
    for (;;) {
      const open = s.indexOf('{{', at)
      if (open === -1 || open + 2 > end) break
      // "\{{" is an escaped mustache, so it is text. "\\{{" is a backslash and a mustache.
      if (open > start && s[open - 1] === '\\' && !(open - 1 > start && s[open - 2] === '\\')) {
        at = open + 2
        continue
      }
      at = this.mustache(open, end)
    }
    this.checkBlockParams(start, end)
  }

  private edit(start: number, end: number, text: string): Edit {
    const edit = { start, end, text }
    this.edits.push(edit)
    return edit
  }

  /** Reads the mustache at `open` and gives the offset after it. */
  private mustache(open: number, end: number): number {
    const s = this.source
    let at = open + 2
    // "{{{{" opens a raw block. Its text stays as it is, up to "{{{{/name}}}}".
    if (s.startsWith('{{', at)) {
      const close = s.indexOf('{{{{/', at)
      const after = close === -1 ? -1 : s.indexOf('}}}}', close)
      return after === -1 ? end : Math.min(after + 4, end)
    }
    if (s[at] === '~') at += 1
    // "{{!-- --}}" can contain "}}". The "--" of "{{!--" can also be the "--" of "--}}".
    if (s.startsWith('!--', at)) return this.after(/--~?\}\}/g, at + 1, end)
    if (s[at] === '!') return this.after(/\}\}/g, at + 1, end)
    // "{{{" (and "{{~{") opens one triple-stash mustache, not a mustache and an object.
    const triple = s[at] === '{'
    return this.body(triple ? at + 1 : at, triple, end)
  }

  private after(pattern: RegExp, from: number, end: number): number {
    pattern.lastIndex = from
    const match = pattern.exec(this.source)
    return match ? Math.min(match.index + match[0].length, end) : end
  }

  /** The length of the mustache close at `at`, or 0. */
  private closeAt(at: number, triple: boolean): number {
    const s = this.source
    if (triple) {
      if (s.startsWith('}}}', at)) return 3
      return s.startsWith('}~}}', at) ? 4 : 0
    }
    if (s.startsWith('}}', at)) return 2
    return s.startsWith('~}}', at) ? 3 : 0
  }

  /** Reads the body of a mustache and gives the offset after the mustache. */
  private body(start: number, triple: boolean, end: number): number {
    const s = this.source
    let at = start
    let parts = 0
    let sole: Call | undefined
    while (at < end) {
      const close = this.closeAt(at, triple)
      if (close > 0) {
        // A literal that is the whole mustache is the helper call itself: `{{array 1 2}}`.
        if (parts === 1 && sole) {
          sole.open.text = sole.open.text.slice(1)
          sole.close.text = sole.close.text.slice(0, -1)
        }
        return at + close
      }
      const char = s[at]
      if (isSpace(char)) {
        at += 1
        continue
      }
      parts += 1
      sole = undefined
      if (char === '"' || char === "'") {
        // A string with no end is an error for Glimmer, not for the rewrite.
        const after = this.stringEnd(at, end)
        if (after === -1 && char === '"') {
          this.quote ??= { offset: at, reason: 'This string has no closing quote.' }
        }
        at = after === -1 ? at + 1 : after
      } else if (char === '[' && isSegmentPrefix(s[at - 1])) {
        const after = this.segmentEnd(at, end)
        at = after === -1 ? at + 1 : after
      } else if (char === '[' || char === '{' || char === '`') {
        const literal =
          char === '['
            ? this.array(at, end)
            : char === '{'
              ? this.object(at, end)
              : this.templateString(at, end)
        sole = literal.call
        at = literal.end
      } else {
        at += 1
      }
    }
    return end
  }

  /**
   * The end of a token that the lexer reads with a rule such as /"(\\["]|[^"])*"/, or -1. The
   * rule matches the longest text: `\"` is an escape when a closing quote comes after it, and
   * the closing quote when no quote comes after it.
   */
  private closingEnd(at: number, end: number, closing: string): number {
    const s = this.source
    let escaped = -1
    for (let i = at + 1; i < end; i += 1) {
      if (s[i] !== closing) continue
      if (s[i - 1] !== '\\') return i + 1
      escaped = i + 1
    }
    return escaped
  }

  private stringEnd(at: number, end: number): number {
    const s = this.source
    const after = this.closingEnd(at, end, s[at]!)
    if (after !== -1 && s[at] === '"' && s[after - 2] === '\\' && after - 2 > at) {
      this.quote ??= {
        offset: at,
        reason:
          'This string ends in a backslash. A template string after it adds quotes, and then Glimmer reads the backslash and the closing quote as an escaped quote.',
      }
    }
    return after
  }

  private segmentEnd(at: number, end: number): number {
    return this.closingEnd(at, end, ']')
  }

  private skipSpace(at: number, end: number): number {
    while (at < end && isSpace(this.source[at])) at += 1
    return at
  }

  private need(helper: HelperName): void {
    this.used.add(helper)
    this.inTemplate.add(helper)
  }

  private enter(kind: LiteralKind, offset: number): void {
    if (this.depth === 0) this.literals.push({ kind, offset })
    this.depth += 1
  }

  /** Separates an item from the item (or the "(array") before it, if no space is between them. */
  private separate(previousEnd: number, at: number): void {
    if (!/\s/.test(this.source.slice(previousEnd, at))) this.edit(at, at, ' ')
  }

  /** Removes a comma. A comma must come after a value, and only one comma. */
  private comma(at: number, items: number, comma: number): number {
    if (items === 0) this.fail(at, 'A comma must come after a value.')
    if (comma !== -1) this.fail(at, 'Two commas give an empty item. Remove one comma.')
    this.edit(at, at + 1, '')
    return at
  }

  /** Changes the closing "]" or "}" at `at` to ")". The spaces before it go, with no newline. */
  private close(open: Edit, last: number, at: number): Literal {
    const start = this.source.slice(last, at).includes('\n') ? at : last
    const close = this.edit(start, at + 1, ')')
    this.depth -= 1
    return { end: at + 1, call: { open, close } }
  }

  private array(start: number, end: number): Literal {
    const s = this.source
    this.need('array')
    this.enter('array', start)
    const open = this.edit(start, start + 1, '(array')
    let at = start + 1
    let items = 0
    let comma = -1
    // The end of the last item: the separator before the next item starts here.
    let previousEnd = at
    // The end of the last item or comma: the spaces before "]" start here.
    let last = at
    for (;;) {
      at = this.skipSpace(at, end)
      const char = s[at]
      if (at >= end || char === '}' || char === ')') this.fail(start, 'This array has no "]".')
      if (char === ']') return this.close(open, last, at)
      if (char === ',') {
        comma = this.comma(at, items, comma)
        at += 1
        last = at
        continue
      }
      if (s.startsWith('...', at)) this.fail(at, 'A spread ("...") is not supported in a literal.')
      if (char === '=' || char === ':' || char === '|' || char === '~') {
        this.fail(
          at,
          `Unexpected "${char}". An array item is a value. For a named value, use an object: { name: value }.`,
        )
      }
      this.separate(previousEnd, at)
      at = this.value(at, end)
      items += 1
      comma = -1
      previousEnd = at
      last = at
    }
  }

  private object(start: number, end: number): Literal {
    const s = this.source
    this.need('hash')
    this.enter('hash', start)
    const open = this.edit(start, start + 1, '(hash')
    const keys = new Set<string>()
    let at = start + 1
    let pairs = 0
    let comma = -1
    let previousEnd = at
    let last = at
    let previousKey = ''
    const helperCall = (offset: number): never =>
      this.fail(
        offset,
        `Expected "," or "}" after the value of "${previousKey}". Put a helper call in parentheses: (helper arg).`,
      )
    for (;;) {
      at = this.skipSpace(at, end)
      const char = s[at]
      if (at >= end || char === ']' || char === ')') this.fail(start, 'This object has no "}".')
      if (char === '}') return this.close(open, last, at)
      if (char === ',') {
        comma = this.comma(at, pairs, comma)
        at += 1
        last = at
        continue
      }
      const afterValue = pairs > 0 && comma === -1
      if (char === '"' || char === "'") {
        const after = this.stringEnd(at, end)
        if (afterValue && (after === -1 || s[this.skipSpace(after, end)] !== ':')) helperCall(at)
        this.fail(
          at,
          'A key in quotes is not supported. Write the key with no quotes: name: value.',
        )
      }
      if (s.startsWith('...', at)) this.fail(at, 'A spread ("...") is not supported in a literal.')
      if (char === '[') this.fail(at, 'A computed key is not supported. A key must be a name.')
      const keyStart = at
      while (at < end && KEY_CHAR.test(s[at]!)) at += 1
      if (at === keyStart) {
        if (afterValue) helperCall(at)
        this.fail(at, `Expected a key. A key is a name, for example "title".`)
      }
      const key = s.slice(keyStart, at)
      const colon = this.skipSpace(at, end)
      if (s[colon] !== ':') {
        if (afterValue) helperCall(keyStart)
        if (s[colon] === '=') this.fail(colon, 'Use ":" between a key and its value.')
        this.fail(keyStart, `The key "${key}" has no value. Write "${key}: value".`)
      }
      if (keys.has(key)) this.fail(keyStart, `The key "${key}" occurs two times in this object.`)
      keys.add(key)
      const valueStart = this.skipSpace(colon + 1, end)
      if (valueStart >= end) this.fail(start, 'This object has no "}".')
      if (s[valueStart] === ',' || s[valueStart] === '}') {
        this.fail(keyStart, `The key "${key}" has no value. Write "${key}: value".`)
      }
      this.separate(previousEnd, keyStart)
      // "key: value" becomes "key=value". A newline around the ":" stays, as Handlebars
      // accepts spaces around "=".
      if (colon > at && !s.slice(at, colon).includes('\n')) this.edit(at, colon, '')
      this.edit(colon, colon + 1, '=')
      const gap = s.slice(colon + 1, valueStart)
      if (gap.length > 0 && !gap.includes('\n')) this.edit(colon + 1, valueStart, '')
      at = this.value(valueStart, end)
      pairs += 1
      comma = -1
      previousEnd = at
      last = at
      previousKey = key
    }
  }

  /** Reads one value of a literal at `start` and gives the offset after it. */
  private value(start: number, end: number): number {
    const s = this.source
    const char = s[start]
    if (char === '[') return this.array(start, end).end
    if (char === '{') return this.object(start, end).end
    if (char === '`') return this.templateString(start, end).end
    if (char === '(') return this.subExpression(start, end)
    if (char === '"' || char === "'") {
      const after = this.stringEnd(start, end)
      if (after === -1) this.fail(start, 'This string has no closing quote.')
      return after
    }
    if (s.startsWith('...', start))
      this.fail(start, 'A spread ("...") is not supported in a literal.')
    // A path, a number or a keyword: `@post.title`, `this.[a b]`, `-1`, `true`.
    let at = start
    while (at < end) {
      if (s[at] === '[' && at > start && isSegmentPrefix(s[at - 1])) {
        const after = this.segmentEnd(at, end)
        if (after === -1) this.fail(at, 'This path segment has no "]".')
        at = after
      } else if (VALUE_END.test(s[at]!)) {
        break
      } else {
        at += 1
      }
    }
    if (at === start) this.fail(start, `Unexpected "${char ?? ''}". Expected a value.`)
    return at
  }

  /** Reads a sub-expression, `(helper ...)`, with the literals in it. */
  private subExpression(start: number, end: number): number {
    const s = this.source
    let at = start + 1
    for (;;) {
      const char = s[at]
      if (at >= end || char === ']' || char === '}')
        this.fail(start, 'This sub-expression has no ")".')
      if (char === ')') return at + 1
      if (char === '"' || char === "'") {
        const after = this.stringEnd(at, end)
        if (after === -1) this.fail(at, 'This string has no closing quote.')
        at = after
      } else if (char === '(') {
        at = this.subExpression(at, end)
      } else if (char === '[' && isSegmentPrefix(s[at - 1])) {
        const after = this.segmentEnd(at, end)
        if (after === -1) this.fail(at, 'This path segment has no "]".')
        at = after
      } else if (char === '[') {
        at = this.array(at, end).end
      } else if (char === '{') {
        at = this.object(at, end).end
      } else if (char === '`') {
        at = this.templateString(at, end).end
      } else {
        at += 1
      }
    }
  }

  /**
   * Reads a template string at `start`. With a `${}`, it becomes `(concat ...)`: each text part
   * becomes a Glimmer string and each `${value}` becomes the value. With no `${}`, it becomes a
   * Glimmer string.
   *
   * The Handlebars lexer reads a string with /"(\\["]|[^"])*"/ and changes only `\"` to `"`
   * ("performAction", case 34). So the text keeps each backslash and each `"` becomes `\"`. A
   * text part cannot end in a backslash: the lexer reads a backslash before the closing quote as
   * an escape when a quote comes later in the template.
   */
  private templateString(start: number, end: number): Literal {
    const s = this.source
    if (this.quote) this.fail(this.quote.offset, this.quote.reason)
    this.enter('template', start)
    // The edits of the delimiters. Their text is known at the end.
    const open = this.edit(start, start + 1, '')
    // For each text part: true when it has text.
    const filled: boolean[] = []
    // The edits after a text part ("${" or the closing backtick), and before ("}").
    const after: Edit[] = []
    const before: Edit[] = []
    let hasText = false
    // The offset of the last escape, when the text part ends in a backslash from "\\".
    let backslash = -1
    let at = start + 1
    for (;;) {
      if (at >= end) this.fail(start, 'This template string has no closing "`".')
      const char = s[at]!
      if (char === '\\') {
        if (at + 1 >= end) this.fail(start, 'This template string has no closing "`".')
        const next = s[at + 1]!
        if (next !== '`' && next !== '$' && next !== '\\') {
          const shown = JSON.stringify(next).slice(1, -1)
          this.fail(
            at,
            `Unknown escape "\\${shown}". In a template string, a backslash escapes only "\`", "$" and "\\".`,
          )
        }
        this.edit(at, at + 2, next)
        hasText = true
        backslash = next === '\\' ? at : -1
        at += 2
        continue
      }
      const closing = char === '`'
      if (closing || (char === '$' && s[at + 1] === '{')) {
        if (backslash !== -1) {
          this.fail(
            backslash,
            'A text part of a template string ends in a backslash. This is not supported: Glimmer reads a backslash before the closing quote of a string as an escape.',
          )
        }
        filled.push(hasText)
        hasText = false
        if (closing) {
          after.push(this.edit(at, at + 1, ''))
          break
        }
        after.push(this.edit(at, at + 2, ''))
        at = this.templateValue(at, end)
        before.push(this.edit(at, at + 1, ''))
        at += 1
        continue
      }
      if (char === '"') this.edit(at, at + 1, '\\"')
      hasText = true
      backslash = -1
      at += 1
    }
    this.depth -= 1
    const close = after[after.length - 1]!
    const values = before.length
    if (values === 0) {
      open.text = '"'
      close.text = '"'
      return { end: at + 1, call: undefined }
    }
    this.need('concat')
    open.text = filled[0] ? '(concat "' : '(concat'
    for (let i = 0; i < values; i += 1) {
      after[i]!.text = filled[i] ? '" ' : ' '
      before[i]!.text = filled[i + 1] ? ' "' : ''
    }
    close.text = filled[values] ? '")' : ')'
    return { end: at + 1, call: { open, close } }
  }

  /** Reads the value of the `${}` at `dollar` and gives the offset of its "}". */
  private templateValue(dollar: number, end: number): number {
    const s = this.source
    const unclosed = () => this.fail(dollar, 'This "${" has no "}".')
    let at = this.skipSpace(dollar + 2, end)
    if (at >= end) unclosed()
    if (s[at] === '}') {
      this.fail(dollar, 'This "${}" has no value. Write a value in it, for example ${@name}.')
    }
    at = this.skipSpace(this.value(at, end), end)
    if (at >= end) unclosed()
    if (s[at] !== '}') {
      this.fail(
        at,
        'Expected "}" after the value of "${". Put a helper call in parentheses: ${(helper arg)}.',
      )
    }
    return at
  }

  /**
   * A block param named "array", "hash" or "concat" hides the helper. In ember-source 7.4.2 the
   * auto-import-builtins plugin uses a local name before the keyword (`hasLocal`):
   * node_modules/ember-source/dist/dev/packages/@ember/template-compiler/lib/plugins/
   * auto-import-builtins.js. In loose mode a block param also comes before a global helper. The
   * check does not know the scope of a block, so it stops for each block param of the template
   * with that name.
   */
  private checkBlockParams(start: number, end: number): void {
    if (this.inTemplate.size === 0) return
    const params = /\bas\s+\|([^|]*)\|/g
    params.lastIndex = start
    for (let match = params.exec(this.source); match; match = params.exec(this.source)) {
      if (match.index + match[0].length > end) break
      const namesStart = match.index + match[0].indexOf('|') + 1
      const names = /\S+/g
      for (let name = names.exec(match[1]!); name; name = names.exec(match[1]!)) {
        const helper = name[0]
        if (isHelperName(helper) && this.inTemplate.has(helper)) {
          const literal = helper === 'concat' ? 'template string' : 'literal'
          this.fail(
            namesStart + name.index,
            `The block param "${helper}" hides the ${helper} helper that a ${literal} needs. Rename the block param.`,
          )
        }
      }
    }
  }
}

/** True when `name` is the name of a helper that the rewrite calls. */
export const isHelperName = (name: string): name is HelperName =>
  name === 'array' || name === 'hash' || name === 'concat'

/** Applies the edits, in the order of their start, to the source. */
export function applyEdits(source: string, edits: readonly Edit[]): string {
  let result = ''
  let at = 0
  for (const edit of edits) {
    result += source.slice(at, edit.start) + edit.text
    at = edit.end
  }
  return result + source.slice(at)
}
