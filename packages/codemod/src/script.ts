// A small reader for the JavaScript of a .gjs or .gts module and of a Vite config. It is not a
// parser: it finds the comments, the strings and the regular expressions, so that a search for
// a name or a token sees only code.
import type { Edit } from './changes.js'

const KEYWORDS_BEFORE_A_VALUE = new Set([
  'return',
  'typeof',
  'instanceof',
  'in',
  'of',
  'new',
  'delete',
  'void',
  'throw',
  'case',
  'do',
  'else',
  'yield',
  'await',
])

/**
 * Gives the source with a space in place of each character of a comment, a string, the text of a
 * template literal (the code in `${}` stays) and a regular expression. The newlines stay, so each
 * offset is the same as in the source.
 */
export function codeOnly(source: string): string {
  const out = source.split('')
  const blank = (from: number, to: number) => {
    for (let k = from; k < to && k < out.length; k += 1) {
      if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' '
    }
  }
  // The brace depth at each open "${" of a template literal.
  const templates: number[] = []
  let depth = 0
  // The last character of code that is not a space, and the last word.
  let previous = ''
  let word = ''
  let inWord = false
  let at = 0

  const templateText = (from: number): number => {
    let i = from
    while (i < source.length) {
      const char = source[i]
      if (char === '\\') {
        i += 2
      } else if (char === '`') {
        blank(from - 1, i + 1)
        previous = 'a'
        return i + 1
      } else if (char === '$' && source[i + 1] === '{') {
        blank(from - 1, i + 2)
        templates.push(depth)
        depth += 1
        previous = '{'
        return i + 2
      } else {
        i += 1
      }
    }
    blank(from - 1, i)
    return i
  }

  while (at < source.length) {
    const char = source[at]!
    if (char === '/' && source[at + 1] === '/') {
      const end = source.indexOf('\n', at)
      const stop = end === -1 ? source.length : end
      blank(at, stop)
      at = stop
    } else if (char === '/' && source[at + 1] === '*') {
      const end = source.indexOf('*/', at + 2)
      const stop = end === -1 ? source.length : end + 2
      blank(at, stop)
      at = stop
    } else if (char === '"' || char === "'") {
      let i = at + 1
      while (i < source.length && source[i] !== char && source[i] !== '\n') {
        i += source[i] === '\\' ? 2 : 1
      }
      blank(at, i + 1)
      at = i + 1
      previous = 'a'
      word = ''
      inWord = false
    } else if (char === '`') {
      at = templateText(at + 1)
      word = ''
      inWord = false
    } else if (char === '/' && startsValue(previous, word)) {
      const end = regexEnd(source, at)
      if (end === -1) {
        previous = char
        at += 1
      } else {
        blank(at, end)
        at = end
        previous = 'a'
      }
      word = ''
    } else if (char === '}' && templates.length > 0 && templates.at(-1) === depth - 1) {
      templates.pop()
      depth -= 1
      at = templateText(at + 1)
      word = ''
    } else {
      if (char === '{') depth += 1
      if (char === '}') depth -= 1
      if (/[\w$]/.test(char)) {
        word = inWord ? word + char : char
        inWord = true
      } else {
        inWord = false
        if (!/\s/.test(char)) word = ''
      }
      if (!/\s/.test(char)) previous = char
      at += 1
    }
  }
  return out.join('')
}

/** A "/" at this place starts a regular expression, not a division. */
function startsValue(previous: string, word: string): boolean {
  if (previous === '') return true
  if (/[\w$]/.test(previous)) return KEYWORDS_BEFORE_A_VALUE.has(word)
  return previous !== ')' && previous !== ']' && previous !== '}'
}

/** The end of the regular expression at `start`, or -1 when no "/" closes it on the line. */
function regexEnd(source: string, start: number): number {
  let i = start + 1
  let inClass = false
  while (i < source.length && source[i] !== '\n') {
    const char = source[i]
    if (char === '\\') {
      i += 2
      continue
    }
    if (char === '[') inClass = true
    else if (char === ']') inClass = false
    else if (char === '/' && !inClass) {
      i += 1
      while (i < source.length && /[a-z]/i.test(source[i]!)) i += 1
      return i
    }
    i += 1
  }
  return -1
}

/** The offsets of each use of a name in code: not a property (`a.name`) and not a part of a name. */
export function occurrences(code: string, name: string): number[] {
  const found: number[] = []
  const pattern = new RegExp(`(?<![\\w$])${name.replace(/\$/g, '\\$')}(?![\\w$])`, 'g')
  for (let match = pattern.exec(code); match; match = pattern.exec(code)) {
    if (/\.\s*$/.test(code.slice(Math.max(0, match.index - 20), match.index))) continue
    found.push(match.index)
  }
  return found
}

/** A specifier of a named import. */
export interface Specifier {
  /** The text of the specifier, with no spaces around it: `hash`, `hash as h`. */
  text: string
  start: number
  end: number
}

/** An `import { ... } from '<from>'` statement. */
export interface NamedImport {
  from: string
  start: number
  /** The end of the statement, after ";" when the statement has one. */
  end: number
  /** The offsets of "{" and "}". */
  open: number
  close: number
  specifiers: Specifier[]
}

/**
 * Finds each `import { ... } from '...'` statement of a module (`import type` statements are not
 * in the list). `code` is `codeOnly(source)`: an "import" in a comment or a string does not count.
 */
export function namedImports(source: string, code: string): NamedImport[] {
  const found: NamedImport[] = []
  const keyword = /(?<![\w$.])import(?![\w$])/g
  const statement = /import\s*\{([^}]*)\}\s*from\s*(['"])([^'"\n]*)\2([ \t]*;)?/y
  for (let match = keyword.exec(code); match; match = keyword.exec(code)) {
    statement.lastIndex = match.index
    const parsed = statement.exec(source)
    if (!parsed) continue
    const open = source.indexOf('{', match.index)
    const close = open + 1 + parsed[1]!.length
    const specifiers: Specifier[] = []
    let offset = open + 1
    for (const part of parsed[1]!.split(',')) {
      const text = part.trim()
      if (text !== '') {
        const start = offset + part.indexOf(text)
        specifiers.push({ text, start, end: start + text.length })
      }
      offset += part.length + 1
    }
    found.push({
      from: parsed[3]!,
      start: match.index,
      end: match.index + parsed[0].length,
      open,
      close,
      specifiers,
    })
  }
  return found
}

/**
 * The edits that remove some specifiers of an import. With no specifier left, the statement goes
 * (with its line, when it is on a line of its own). Gives `null` when the format of the import is
 * not one that the edit knows: specifiers on lines of their own, or all on one line.
 */
export function removeSpecifiers(
  source: string,
  statement: NamedImport,
  remove: ReadonlySet<string>,
): Edit[] | null {
  const kept = statement.specifiers.filter(specifier => !remove.has(specifier.text))
  if (kept.length === statement.specifiers.length) return []
  if (kept.length === 0) return [wholeLines(source, statement.start, statement.end)]
  const inner = source.slice(statement.open + 1, statement.close)
  if (!inner.includes('\n')) {
    const lead = /^\s*/.exec(inner)![0]
    const trail = /,?\s*$/.exec(inner)![0]
    const text = lead + kept.map(specifier => specifier.text).join(', ') + trail
    return [{ start: statement.open + 1, end: statement.close, text }]
  }
  const edits: Edit[] = []
  for (const specifier of statement.specifiers) {
    if (!remove.has(specifier.text)) continue
    const lineStart = source.lastIndexOf('\n', specifier.start - 1) + 1
    const lineEnd = source.indexOf('\n', specifier.end)
    const before = source.slice(lineStart, specifier.start)
    const after = source.slice(specifier.end, lineEnd)
    if (lineEnd === -1 || !/^\s*$/.test(before) || !/^,?\s*$/.test(after)) return null
    edits.push({ start: lineStart, end: lineEnd + 1, text: '' })
  }
  return edits
}

/**
 * An edit that removes [start, end). When only spaces are around it on its lines, the edit
 * removes the lines too.
 */
export function wholeLines(source: string, start: number, end: number): Edit {
  const lineStart = source.lastIndexOf('\n', start - 1) + 1
  const newline = source.indexOf('\n', end)
  const lineEnd = newline === -1 ? source.length : newline + 1
  if (/^[ \t]*$/.test(source.slice(lineStart, start)) && /^\s*$/.test(source.slice(end, lineEnd))) {
    return { start: lineStart, end: lineEnd, text: '' }
  }
  return { start, end, text: '' }
}
