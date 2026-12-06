import { describe, expect, it } from 'vitest'
import { _preprocess, _print } from 'ember-template-compiler'
import { rewriteLiterals } from '../src/index'
import { applyEdits, Scanner } from '../src/scan'

// The Handlebars parser in ember-source 7.4.2 is the reference for the array and hash literals
// ("ArrayLiteral" and "HashLiteral" in `parseWithoutProcessing`,
// node_modules/ember-source/dist/dev/packages/shared-chunks/compiler-BHFFl-fv.js, line 3568).
// `options.syntax.square` is 'string' (the default), 'node' or a function, and
// `options.syntax.hash` is a function (the default makes a HashLiteral node).
//
// Glimmer cannot compile an ArrayLiteral or a HashLiteral node: with `square: 'node'`,
// `_preprocess` stops with "this[node.type] is not a function". Thus the test gives a function
// for each option. With a function, the lexer reads "[" as OPEN_ARRAY, as it does for 'node'
// (case 9 of the lexer), and the parser calls the function with the same arguments as
// `arrayLiteralNode` and `hashLiteralNode`. The function keeps the place of each literal, and
// gives Glimmer a `(array ...)` or `(hash ...)` sub-expression, as Veneer does.

interface Position {
  line: number
  column: number
}
interface Location {
  start: Position
  end: Position
}
interface Found {
  kind: 'array' | 'hash'
  start: number
  end: number
}

/** Gives the offset of a parser position (the line starts at 1, the column at 0). */
function offsets(source: string): (position: Position) => number {
  const starts = [0]
  for (let i = source.indexOf('\n'); i !== -1; i = source.indexOf('\n', i + 1)) starts.push(i + 1)
  return position => starts[position.line - 1]! + position.column
}

function call(helper: 'array' | 'hash', loc: Location, params: unknown[], hash: unknown) {
  const path = {
    type: 'PathExpression',
    original: helper,
    head: helper,
    tail: [],
    parts: [helper],
    data: false,
    this: false,
    depth: 0,
    loc,
  }
  return { type: 'SubExpression', path, params, hash, loc }
}

/** Parses the template with the parser of ember-source 7.4.2 and the array and hash literals. */
function upstream(source: string): { found: Found[]; printed: string } {
  const found: Found[] = []
  const offset = offsets(source)
  const record = (kind: Found['kind'], loc: Location) =>
    found.push({ kind, start: offset(loc.start), end: offset(loc.end) })
  // The types of ember-source 7.4.2 do not have `syntax` in HandlebarsParseOptions
  // (types/stable/@glimmer/syntax/lib/parser/tokenizer-event-handlers.d.ts), but
  // `parseWithoutProcessing` reads it.
  const parseOptions = {
    srcName: 'upstream.hbs',
    syntax: {
      square(items: unknown[], loc: Location) {
        record('array', loc)
        return call('array', loc, items, { type: 'Hash', pairs: [], loc })
      },
      hash(hash: { pairs: unknown[] }, loc: Location) {
        record('hash', loc)
        return call('hash', loc, [], hash)
      },
    },
  }
  const ast = _preprocess(source, { mode: 'codemod', parseOptions })
  return { found: sorted(found), printed: print(ast) }
}

const sorted = (spans: Found[]) =>
  [...spans].sort((a, b) => a.start - b.start || b.end - a.end || a.kind.localeCompare(b.kind))

/**
 * Prints the template. A mustache with only a sub-expression, `{{(hash a=1)}}`, prints as the
 * call, `{{hash a=1}}`: this is the same value.
 */
function print(ast: ReturnType<typeof _preprocess>): string {
  visit(ast, node => {
    if (node['type'] !== 'MustacheStatement') return
    const path = node['path'] as Record<string, unknown>
    const params = node['params'] as unknown[]
    const hash = node['hash'] as { pairs: unknown[] }
    if (path['type'] !== 'SubExpression' || params.length > 0 || hash.pairs.length > 0) return
    node['path'] = path['path']
    node['params'] = path['params']
    node['hash'] = path['hash']
  })
  return _print(ast)
}

function visit(node: unknown, visitor: (node: Record<string, unknown>) => void): void {
  if (Array.isArray(node)) {
    for (const child of node) visit(child, visitor)
  } else if (node !== null && typeof node === 'object' && 'type' in node) {
    const record = node as Record<string, unknown>
    visitor(record)
    for (const [key, value] of Object.entries(record)) if (key !== 'loc') visit(value, visitor)
  }
}

/** The array and hash literals that Veneer finds, and its rewrite. */
function veneer(source: string): { found: Found[]; edits: Scanner['edits']; code: string } {
  const scanner = new Scanner(source)
  scanner.template(0, source.length)
  const found = scanner.spans.flatMap(span =>
    span.kind === 'array' || span.kind === 'hash'
      ? [{ kind: span.kind, start: span.start, end: span.end }]
      : [],
  )
  const edits = [...scanner.edits].sort((a, b) => a.start - b.start)
  return { found: sorted(found), edits, code: applyEdits(source, edits) }
}

/** The checks for one template that the parser reads. */
function compare(source: string): void {
  const reference = upstream(source)
  const ours = veneer(source)
  // The same literals, at the same places.
  expect(ours.found, source).toEqual(reference.found)
  // No change outside a literal.
  for (const edit of ours.edits) {
    const inside = reference.found.some(span => span.start <= edit.start && edit.end <= span.end)
    expect(inside, `${source}: the edit at ${edit.start} is not in a literal`).toBe(true)
  }
  expect(ours.code).toBe(rewriteLiterals(source))
  // Stock Glimmer reads the rewrite as the parser reads the literals.
  expect(print(_preprocess(ours.code, { mode: 'codemod' })), source).toBe(reference.printed)
}

// Templates that the parser reads with the array and hash literals.
const templates: [string, string][] = [
  ['the array argument of the post', '<Hello @people={{["Tom" "Katie" @person]}} />'],
  ['the hash argument of the post', '<Greet @greeting={{hello="Hello" target="world"}} />'],
  [
    'the array of hash literals of the post',
    [
      '<template>',
      '  {{greet ',
      '    [',
      '      (greeting="Good night" target="sky")',
      '      (greeting="Good night" target="air")',
      '      (greeting="Good night" target="noises everywhere")',
      '    ]',
      '  }}',
      '</template>',
    ].join('\n'),
  ],
  ['a hash literal in a sub-expression', '{{greet (greeting="x" target="y")}}'],
  ['a hash literal as the full mustache in the text', '<p>{{a=1 b="2"}}</p>'],
  ['a hash literal with spaces', '{{ a = 1 }} {{foo ( b = 2 )}}'],
  ['a hash literal with whitespace control', '{{~a=1~}}'],
  ['nested literals', '{{foo (a=(b=[1 (c=2) []]) d=[[3] [4 5]])}}'],
  ['a hash literal in a named param', '{{foo bar=(a=1)}}'],
  [
    'literals in blocks',
    '{{#each [(a=1) (a=2)] as |o|}}{{#let (b=o) as |p|}}{{p.b.a}}{{/let}}{{/each}}',
  ],
  ['a literal in else if', '{{#if a}}x{{else if (eq b (c=1))}}y{{/if}}'],
  ['a literal in yield', '{{yield (a=1) [2] to="inverse"}}'],
  ['a literal in a modifier', '<button {{on "click" (fn this.go (id=1) [2])}}>Go</button>'],
  ['a literal in an attribute', '<div class={{join ["a" "b"]}} data-x={{a=1}}></div>'],
  ['a literal in a triple-stash', '{{{format (a=1) [2]}}}'],
  ['an array as the full mustache', '{{[1 2 3]}}'],
  ['an array of a path, with a space', '{{[weird key]}}'],
  ['keys that the parser reads as an ID', '{{foo (data-id=1 $b=2 _c=3 d:e=4 true=5 1=6)}}'],
  [
    'brackets and parentheses that stay',
    '<p class="[a] (b=1)">[1 2] (c=3) {d: 4}</p>{{foo "[x]" \'(y=1)\'}}{{! [1] (a=1) }}{{!-- {{a=1}} [2] --}}',
  ],
  ['named params with no literal', '{{foo a=1 b=(bar c=2)}}{{#foo d=1}}x{{/foo}}'],
  ['many lines with CR LF', '{{foo\r\n  (a=1\r\n   b=[1\r\n 2])\r\n}}'],
]

describe('the literals of the Handlebars parser', () => {
  it.each(templates)('are the literals of Veneer: %s', (_name, source) => {
    compare(source)
  })

  it('stops for the hash literal in a triple-stash, as Glimmer does', () => {
    expect(() => upstream('{{{a=1}}}')).toThrow('Parse error')
    expect(rewriteLiterals('{{{a=1}}}')).toBe('{{{a=1}}}')
  })
})

// A legacy segment literal: `[...]` after ".", "/" or "@" is one segment of a path. The default
// parser (`square: 'string'`) reads it so. With the array literals on, the parser stops for it:
// "[" is OPEN_ARRAY in each place. Veneer keeps the meaning of stock Glimmer: the text does not
// change.
describe('legacy segment literals', () => {
  const segments: [string, string][] = [
    ['{{foo.[bar baz]}}', 'foo.bar baz'],
    ['{{this.[foo bar]}}', 'this.foo bar'],
    ['{{@items.[0]}}', '@items.0'],
    ['{{foo bar.[0]}}', 'bar.0'],
  ]

  it.each(segments)(
    '%s is a path for stock Glimmer, and Veneer does not change it',
    (source, path) => {
      expect(_print(_preprocess(source, { mode: 'codemod' }))).toContain(path)
      expect(() => upstream(source)).toThrow('Parse error')
      expect(rewriteLiterals(source)).toBe(source)
    },
  )

  // `{{[weird key]}}` is one path for stock Glimmer, but an array for the parser with the array
  // literals on, and for Veneer. The README of the compiler tells to write `this.[weird key]`.
  it('reads {{[weird key]}} as an array, as the parser with the array literals does', () => {
    const stock = _preprocess('{{[weird key]}}', { mode: 'codemod' }).body[0]
    expect(stock).toMatchObject({ type: 'MustacheStatement', path: { original: 'weird key' } })
    expect(upstream('{{[weird key]}}').found).toEqual([{ kind: 'array', start: 2, end: 13 }])
    expect(rewriteLiterals('{{[weird key]}}')).toBe('{{array weird key}}')
  })
})

// A random template of the grammar of the parser, with the array and hash literals. The
// generator is deterministic (mulberry32), so a failure repeats with the same seed.
function random(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function generator(next: () => number) {
  const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!
  const space = () => pick([' ', ' ', '  ', '\n', '\n  ', '\r\n'])
  const gap = () => pick(['', '', ' ', '\n'])
  const values = ['a', 'this.b', '@c', 'd.e', '"s"', "'t'", '"(x=1)"', '"[y]"', '1', '-2', 'true']
  const keys = ['a', 'b-c', '$d', 'e_f', 'true', 'g:h']
  const pairs = (depth: number) => {
    const count = 1 + Math.floor(next() * 3)
    const used = new Set<string>()
    const parts: string[] = []
    for (let i = 0; i < count; i += 1) {
      const key = pick(keys)
      if (used.has(key)) continue
      used.add(key)
      parts.push(`${key}${gap()}=${gap()}${expression(depth + 1)}`)
    }
    return parts.join(space())
  }
  const expression = (depth: number): string => {
    const roll = depth > 3 ? 0 : next()
    if (roll < 0.5) return pick(values)
    if (roll < 0.7) {
      const count = Math.floor(next() * 4)
      const items = Array.from({ length: count }, () => expression(depth + 1))
      return `[${gap()}${items.join(space())}${gap()}]`
    }
    if (roll < 0.85) return `(${gap()}${pairs(depth)}${gap()})`
    const params = Array.from({ length: Math.floor(next() * 3) }, () => expression(depth + 1))
    const named = next() < 0.3 ? space() + pairs(depth) : ''
    return `(${gap()}${pick(['helper', 'this.fn', 'x.y'])}${params.map(p => space() + p).join('')}${named}${gap()})`
  }
  const mustache = () => {
    const roll = next()
    if (roll < 0.25) return `{{${gap()}${pairs(0)}${gap()}}}`
    if (roll < 0.35) return `{{${expression(1)}}}`
    if (roll < 0.45) {
      return `{{#each ${expression(1)} as |item|}}{{item}}{{/each}}`
    }
    const params = Array.from({ length: Math.floor(next() * 3) }, () => expression(1))
    const named = next() < 0.3 ? space() + pairs(0) : ''
    return `{{${gap()}${pick(['foo', 'this.bar', '@baz'])}${params.map(p => space() + p).join('')}${named}${gap()}}}`
  }
  const text = () =>
    pick([' ', '\n', 'a', '[x]', '(y=1)', '<p>[1 2] (c=3)</p>', '<div title="[a] (b=2)"></div>'])
  return () => {
    let source = ''
    const count = 1 + Math.floor(next() * 6)
    for (let i = 0; i < count; i += 1) source += next() < 0.6 ? mustache() : text()
    return source
  }
}

describe('random templates of the grammar of the parser', () => {
  it('have the literals of the parser in Veneer, and the same meaning after the rewrite', () => {
    const template = generator(random(17))
    let literals = 0
    let rejected = 0
    for (let run = 0; run < 1500; run += 1) {
      const source = template()
      let found: Found[]
      try {
        found = upstream(source).found
      } catch {
        // A template that the parser rejects: stock Glimmer rejects the rewrite too.
        rejected += 1
        expect(() => _preprocess(rewriteLiterals(source)), JSON.stringify(source)).toThrow()
        continue
      }
      compare(source)
      literals += found.length
    }
    // The generator must give many literals, or the test checks nothing.
    expect(literals).toBeGreaterThan(1500)
    // The parser rejects `true = 1`: before a space, "true" is a boolean (see hash-literals.test.ts).
    expect(rejected).toBeGreaterThan(0)
    expect(rejected).toBeLessThan(600)
  })
})
