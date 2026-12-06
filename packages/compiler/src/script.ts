// A small reader for the JavaScript of a .gjs or .gts module. It is not a parser: it finds the
// comments, the strings, the template literals and the regular expressions, so that a search for
// a brace or a name sees only code. It is a copy of `codeOnly` in packages/codemod/src/script.ts.
// The codemod uses the compiler, not the reverse, so the compiler keeps its own copy.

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
