import { describe, expect, it } from 'vitest'
import { _preprocess } from 'ember-template-compiler'
import { LiteralError, rewriteLiterals } from '../src/index'

// A property test with random templates. For each template, the rewrite either stops with a
// LiteralError, or gives a result with the same line count that a second rewrite does not change.
// The generator is deterministic (mulberry32), so a failure repeats with the same seed.
function random(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const lines = (text: string) => text.split('\n').length

// The parts of the literal syntax, the template string syntax and Handlebars.
const literalParts = [
  '{{',
  '}}',
  '{{{',
  '}}}',
  '{{~',
  '~}}',
  '{{!',
  '{{!--',
  '--}}',
  '{{{{raw}}}}',
  '{{{{/raw}}}}',
  '\\{{',
  '[',
  ']',
  '{',
  '}',
  '(',
  ')',
  ',',
  ':',
  ' ',
  '\n',
  '\r\n',
  'a',
  'x.y',
  'this.[a b]',
  '@b',
  '"s"',
  "'t'",
  '"',
  "'",
  '1',
  '-2',
  'foo',
  '=',
  '...',
  'as |x|',
  'as |hash|',
  '<p>',
  '</p>',
  '.',
  '#each',
  '/each',
]
const templateParts = ['`', '`', '${', '${', '}', '\\', '\\`', '\\$', '\\\\', '$', 'as |concat|']

function template(next: () => number, parts: string[]): string {
  let text = ''
  const count = 1 + Math.floor(next() * 24)
  for (let i = 0; i < count; i += 1) text += parts[Math.floor(next() * parts.length)]
  return text
}

function check(source: string): 'error' | 'rewrote' {
  let first: string
  try {
    first = rewriteLiterals(source)
  } catch (error) {
    if (!(error instanceof LiteralError)) {
      throw new Error(`${String(error)} for ${JSON.stringify(source)}`, { cause: error })
    }
    return 'error'
  }
  expect(lines(first), JSON.stringify(source)).toBe(lines(source))
  expect(rewriteLiterals(first), JSON.stringify(source)).toBe(first)
  return 'rewrote'
}

describe('the rewrite of random templates', () => {
  it('stops only with a LiteralError, keeps the lines, and is stable on a second pass', () => {
    const next = random(7)
    const parts = [...literalParts, ...templateParts]
    const seen = { error: 0, rewrote: 0 }
    for (let run = 0; run < 4000; run += 1) seen[check(template(next, parts))] += 1
    // The generator must give both outcomes, or the property tests nothing.
    expect(seen.error).toBeGreaterThan(100)
    expect(seen.rewrote).toBeGreaterThan(100)
  })

  it('holds for template strings in a mustache', () => {
    const next = random(11)
    const inner = [...templateParts, 'a', ' ', '\n', '"', "'", '[', ']', '{', '(', ')', '@x']
    const seen = { error: 0, rewrote: 0 }
    for (let run = 0; run < 4000; run += 1) {
      seen[check(`<p>{{foo \`${template(next, inner)}}}</p>`)] += 1
    }
    expect(seen.error).toBeGreaterThan(100)
    expect(seen.rewrote).toBeGreaterThan(100)
  })
})

// A valid template string: text, with "${}" values, and template strings in the values.
const textParts = ['a', ' ', '"', "'", '\\', '`', '$', '{', '}', '${', '\n', '}}', 'é']
const escape = (value: string) => value.replace(/[\\`]|\$(?=\{)/g, char => `\\${char}`)

function text(next: () => number): string {
  let value = ''
  const count = Math.floor(next() * 5)
  for (let i = 0; i < count; i += 1) value += textParts[Math.floor(next() * textParts.length)]
  // A text part that ends in a backslash is an error (see the template string tests).
  return escape(value.endsWith('\\') ? `${value}z` : value)
}

function value(next: () => number, depth: number): string {
  const values = ['@a', 'this.b', '1', '"s"', 'true', '(t "x")', '[1, `c`]', '{ a: 1 }']
  if (depth < 2 && next() < 0.3) return templateString(next, depth + 1)
  return values[Math.floor(next() * values.length)]!
}

function templateString(next: () => number, depth: number): string {
  let source = '`' + text(next)
  const count = Math.floor(next() * 4)
  for (let i = 0; i < count; i += 1) {
    const space = next() < 0.2 ? '\n ' : next() < 0.3 ? ' ' : ''
    source += '${' + space + value(next, depth) + space + '}' + text(next)
  }
  return source + '`'
}

describe('the rewrite of random template strings', () => {
  it('gives Glimmer that parses, with the same lines, stable on a second pass', () => {
    const next = random(13)
    for (let run = 0; run < 2000; run += 1) {
      const source = `<p>{{foo ${templateString(next, 0)}}}</p>{{${templateString(next, 0)}}}`
      const result = rewriteLiterals(source)
      expect(lines(result), source).toBe(lines(source))
      expect(rewriteLiterals(result), source).toBe(result)
      expect(() => _preprocess(result), `${source}\n${result}`).not.toThrow()
    }
  })
})
