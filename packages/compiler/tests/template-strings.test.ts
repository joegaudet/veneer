import { describe, expect, it } from 'vitest'
import { _preprocess } from 'ember-template-compiler'
import { LiteralError, rewriteLiterals } from '../src/index'

const lines = (text: string) => text.split('\n').length

// Each case is [name, template, the template after the rewrite].
const rewrites: [string, string, string][] = [
  // The places of a template string.
  ['the whole mustache', '{{`Hello ${@name}!`}}', '{{concat "Hello " @name "!"}}'],
  [
    'an argument of a component',
    '<Foo @label={{`${@count} items`}} />',
    '<Foo @label={{concat @count " items"}} />',
  ],
  ['an attribute', '<div class={{`a ${b}`}}></div>', '<div class={{concat "a " b}}></div>'],
  ['a param', '{{foo `a${b}`}}', '{{foo (concat "a" b)}}'],
  ['a named param', '{{foo bar=`a${b}`}}', '{{foo bar=(concat "a" b)}}'],
  ['an item of an array', '{{foo [`a${b}`, 1]}}', '{{foo (array (concat "a" b) 1)}}'],
  [
    'a value of an object',
    '{{foo { label: `${n} items`, b: `z` }}}',
    '{{foo (hash label=(concat n " items") b="z")}}',
  ],
  ['items with no separator', '{{foo [`a``b`]}}', '{{foo (array "a" "b")}}'],
  ['a sub-expression', '{{foo (bar `x${y}`)}}', '{{foo (bar (concat "x" y))}}'],
  ['a block', '{{#if `${a}`}}x{{/if}}', '{{#if (concat a)}}x{{/if}}'],
  ['with a literal', '{{foo [1] `a${b}`}}', '{{foo (array 1) (concat "a" b)}}'],
  ['whitespace control', '{{~`a${b}`~}}', '{{~concat "a" b~}}'],
  ['a triple-stash', '{{{`<b>${x}</b>`}}}', '{{{concat "<b>" x "</b>"}}}'],
  // The values in "${}".
  ['only a value', '{{`${@a}`}}', '{{concat @a}}'],
  ['two values with no text', '{{`${a}${b}`}}', '{{concat a b}}'],
  ['a sub-expression value', '{{`${(t "hi")} there`}}', '{{concat (t "hi") " there"}}'],
  [
    'literal values',
    '{{`n=${1} ${"s"} ${true} ${null}`}}',
    '{{concat "n=" 1 " " "s" " " true " " null}}',
  ],
  ['a string value with "}"', '{{`a${"}"}`}}', '{{concat "a" "}"}}'],
  ['an array value', '{{`${[1, 2]}`}}', '{{concat (array 1 2)}}'],
  ['an object value', '{{foo `${{ a: 1 }}`}}', '{{foo (concat (hash a=1))}}'],
  ['a template string value', '{{`a ${`b ${c}`} d`}}', '{{concat "a " (concat "b " c) " d"}}'],
  ['a template string value with no "${}"', '{{`a${`b`}`}}', '{{concat "a" "b"}}'],
  ['a template string value with "}"', '{{`a${`}`}`}}', '{{concat "a" "}"}}'],
  ['spaces around the value', '{{`x${ a }y`}}', '{{concat "x"  a  "y"}}'],
  // No "${}": a string.
  ['no "${}"', '{{foo `abc`}}', '{{foo "abc"}}'],
  ['no "${}" as the whole mustache', '{{`abc`}}', '{{"abc"}}'],
  ['an empty template string', '{{foo ``}}', '{{foo ""}}'],
  ['an empty template string as the whole mustache', '{{``}}', '{{""}}'],
  // The text.
  ['an escaped backtick', '{{`a\\`b`}}', '{{"a`b"}}'],
  ['an escaped "${"', '{{`\\${x}`}}', '{{"${x}"}}'],
  ['an escaped "$"', '{{`\\$`}}', '{{"$"}}'],
  ['an escaped backslash', '{{`a\\\\b`}}', '{{"a\\b"}}'],
  ['a double quote', '{{`say "hi" ${n}`}}', '{{concat "say \\"hi\\" " n}}'],
  ['a backslash before a double quote', '{{`a\\\\"b`}}', '{{"a\\\\"b"}}'],
  ['a single quote', "{{`it's ${n}`}}", '{{concat "it\'s " n}}'],
  ['a "$" with no "{"', '{{`$5 ${n} a$`}}', '{{concat "$5 " n " a$"}}'],
  ['braces in the text', '{{`{a} b}c }}`}}', '{{"{a} b}c }}"}}'],
  ['a mustache in the text', '{{`{{x}}`}}', '{{"{{x}}"}}'],
  // Newlines stay where they are, so the line numbers do not change.
  ['a newline in the text', '{{`a\nb ${c}\nd`}}', '{{concat "a\nb " c "\nd"}}'],
  ['newlines around the value', '{{`a${\n  c\n}b`}}', '{{concat "a" \n  c\n "b"}}'],
  ['a CRLF line end in the text', '{{`a\r\nb`}}', '{{"a\r\nb"}}'],
  // What stays the same.
  ['a backtick in text and HTML', '<code>`x ${y}`</code>', '<code>`x ${y}`</code>'],
  ['a backtick in a string', '{{foo "`a${b}`"}}', '{{foo "`a${b}`"}}'],
  ['a backtick in a comment', '{{! `a${b}` }}', '{{! `a${b}` }}'],
  ['a backtick in a path segment', '{{this.[a`b]}}', '{{this.[a`b]}}'],
  // A string that ends in `\"` (no quote comes after it) can come after a template string.
  ['a backslash string after it', '{{foo `b` "a\\"}}', '{{foo "b" "a\\"}}'],
]

describe('template strings', () => {
  it.each(rewrites)('rewrites %s', (_name, template, expected) => {
    expect(rewriteLiterals(template)).toBe(expected)
  })

  it.each(rewrites)('keeps the line count for %s', (_name, template) => {
    expect(lines(rewriteLiterals(template))).toBe(lines(template))
  })

  it.each(rewrites)('gives Glimmer that parses for %s', (_name, template) => {
    expect(() => _preprocess(rewriteLiterals(template))).not.toThrow()
  })
})

// Each case is [name, template, a part of the message, line, column].
const errors: [string, string, string, number, number][] = [
  ['no closing backtick', '{{foo `abc}}', 'This template string has no closing "`"', 1, 7],
  [
    'an escaped closing backtick',
    '{{foo `abc\\`}}',
    'This template string has no closing "`"',
    1,
    7,
  ],
  ['a "${" with no "}"', '{{`a${b', 'This "${" has no "}"', 1, 5],
  ['an empty "${}"', '{{`a${}`}}', 'This "${}" has no value', 1, 5],
  ['a "${}" with only spaces', '{{`a${ \n }`}}', 'This "${}" has no value', 1, 5],
  ['a helper call with no parentheses', '{{`${t "x"}`}}', 'Put a helper call in parentheses', 1, 8],
  ['a backtick after the value', '{{foo `a${b`}}', 'Expected "}" after the value', 1, 12],
  ['a bad value', '{{`${=}`}}', 'Unexpected "="', 1, 6],
  ['an unknown escape', '{{`a\\nb`}}', 'Unknown escape "\\n"', 1, 5],
  ['an escape at the end of the template', '{{`a\\', 'This template string has no closing', 1, 3],
  ['a text part that ends in a backslash', '{{`a\\\\${b}`}}', 'ends in a backslash', 1, 5],
  ['a template string that ends in a backslash', '{{`a\\\\`}}', 'ends in a backslash', 1, 5],
  ['an error in a "${}"', '{{`${[1,, 2]}`}}', 'Two commas', 1, 9],
  ['an error on a later line', '{{`line 1\nline 2 ${}`}}', 'This "${}" has no value', 2, 8],
  ['a key that is a template string', '{{foo { `a`: 1 }}}', 'Expected a key', 1, 9],
  // The rewrite adds quotes. A quote changes the end of an earlier string with no closing quote,
  // or of an earlier string that ends in `\"`.
  [
    'a string with no closing quote before it',
    '{{foo "a `b`}}',
    'This string has no closing quote',
    1,
    7,
  ],
  [
    'a string that ends in a backslash before it',
    '{{foo "a\\" `b`}}',
    'This string ends in a backslash',
    1,
    7,
  ],
  [
    'a block param named "concat"',
    '{{#each xs as |concat|}}{{`${concat}`}}{{/each}}',
    'The block param "concat" hides the concat helper',
    1,
    16,
  ],
]

describe('template string errors', () => {
  it.each(errors)('reports %s', (_name, template, message, line, column) => {
    let error: unknown
    try {
      rewriteLiterals(template)
    } catch (caught) {
      error = caught
    }
    expect(error).toBeInstanceOf(LiteralError)
    const literalError = error as LiteralError
    expect(literalError.reason).toContain(message)
    expect({ line: literalError.line, column: literalError.column }).toEqual({ line, column })
  })

  it('accepts a block param named "concat" when no template string needs the helper', () => {
    const template = '{{#each xs as |concat|}}{{`a`}}{{/each}}'
    expect(rewriteLiterals(template)).toBe('{{#each xs as |concat|}}{{"a"}}{{/each}}')
  })
})

// The text of a template string must become a Glimmer string with the same value. The Handlebars
// lexer of ember-source 7.4.2 changes only `\"` in a string: `"a\"b"` is `a"b` and `"a\b"` is
// `a\b`. This test parses each result with the Glimmer parser and reads the string back.
type Node = { type: string; [key: string]: unknown }

function strings(template: string): string[] {
  const found: string[] = []
  const visit = (node: unknown) => {
    if (Array.isArray(node)) node.forEach(visit)
    else if (node && typeof node === 'object') {
      const typed = node as Node
      if (typed.type === 'StringLiteral') found.push(typed['value'] as string)
      for (const [key, value] of Object.entries(typed)) if (key !== 'loc') visit(value)
    }
  }
  visit(_preprocess(template))
  return found
}

// The JavaScript source of a template string with the text `value`.
const escape = (value: string) => value.replace(/[\\`]|\$(?=\{)/g, char => `\\${char}`)

// A small deterministic random generator (mulberry32), so a failure repeats.
function random(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('the text of a template string', () => {
  const parts = ['a', ' ', '"', "'", '\\', '`', '$', '{', '}', '${', '}}', '{{', '\n', 'é', '😀']

  it('gives the same text after the Glimmer parser reads it', () => {
    const next = random(1)
    for (let run = 0; run < 500; run += 1) {
      let value = ''
      const count = Math.floor(next() * 8)
      for (let i = 0; i < count; i += 1) value += parts[Math.floor(next() * parts.length)]
      const template = `{{foo \`${escape(value)}\` \`${escape(value)}\${x}\`}}`
      if (value.endsWith('\\')) {
        expect(() => rewriteLiterals(template)).toThrow(LiteralError)
        continue
      }
      const result = rewriteLiterals(template)
      expect(lines(result)).toBe(lines(template))
      expect(strings(result)).toEqual(value === '' ? [''] : [value, value])
    }
  })
})
