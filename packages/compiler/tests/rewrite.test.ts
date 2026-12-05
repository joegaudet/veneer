import { describe, expect, it } from 'vitest'
import { LiteralError, rewriteLiterals } from '../src/index'

const lines = (text: string) => text.split('\n').length

// Each case is [name, template, the template after the rewrite].
const rewrites: [string, string, string][] = [
  // Arrays and objects.
  ['an array as a param', '{{foo [1, 2]}}', '{{foo (array 1 2)}}'],
  ['an array of paths and strings', '{{foo [a, b, "c"]}}', '{{foo (array a b "c")}}'],
  [
    'an object as a param',
    '{{foo { title: @post.title, count: 1 }}}',
    '{{foo (hash title=@post.title count=1)}}',
  ],
  ['an object that ends in "}}}"', '{{foo {a: 1}}}', '{{foo (hash a=1)}}'],
  ['an empty array', '{{foo []}}', '{{foo (array)}}'],
  ['an empty object', '{{foo {}}}', '{{foo (hash)}}'],
  ['an array with no spaces', '{{foo [1,2,3]}}', '{{foo (array 1 2 3)}}'],
  ['an object with no spaces', '{{foo {a:1,b:"x"}}}', '{{foo (hash a=1 b="x")}}'],
  ['an array with no commas', '{{foo [1 2 3]}}', '{{foo (array 1 2 3)}}'],
  ['an object with no commas', '{{foo { a: 1 b: 2 }}}', '{{foo (hash a=1 b=2)}}'],
  ['a comma before a space', '{{foo [1 ,2]}}', '{{foo (array 1 2)}}'],
  ['a trailing comma in an array', '{{foo [1, 2,]}}', '{{foo (array 1 2)}}'],
  ['a trailing comma in an object', '{{foo { a: 1, }}}', '{{foo (hash a=1)}}'],
  ['items with no separator', '{{foo [(a)(b)"c"]}}', '{{foo (array (a) (b) "c")}}'],
  [
    'all the kinds of value',
    '{{foo [-1, 2.5, true, false, null, undefined, @arg, this.x, x.y, "s", \'t\']}}',
    '{{foo (array -1 2.5 true false null undefined @arg this.x x.y "s" \'t\')}}',
  ],
  [
    'keys that Glimmer accepts as hash keys',
    '{{foo { data-id: 1, $b: 2, _c: 3, d1: 4, 5: 6 }}}',
    '{{foo (hash data-id=1 $b=2 _c=3 d1=4 5=6)}}',
  ],
  // Nested literals and sub-expressions.
  [
    'nested literals',
    '{{foo [[1, 2], { a: [3], b: {} }]}}',
    '{{foo (array (array 1 2) (hash a=(array 3) b=(hash)))}}',
  ],
  ['adjacent nested arrays', '{{foo [[1][2]]}}', '{{foo (array (array 1) (array 2))}}'],
  [
    'literals in a sub-expression',
    '{{foo (bar [1] baz={ a: 1 })}}',
    '{{foo (bar (array 1) baz=(hash a=1))}}',
  ],
  [
    'a sub-expression in a literal',
    '{{foo [(concat "a" [1]), { b: (bar x=[2]) }]}}',
    '{{foo (array (concat "a" (array 1)) (hash b=(bar x=(array 2))))}}',
  ],
  [
    'a literal as a named param',
    '{{foo bar=[1] baz={ a: 1 }}}',
    '{{foo bar=(array 1) baz=(hash a=1)}}',
  ],
  [
    'a literal and a named param',
    '{{my-helper [1, 2] opts={ a: 1 }}}',
    '{{my-helper (array 1 2) opts=(hash a=1)}}',
  ],
  // A literal that is the whole mustache becomes the helper call itself.
  ['an array as the whole mustache', '{{[1, 2]}}', '{{array 1 2}}'],
  ['an object as the whole mustache', '{{ { a: 1 } }}', '{{ hash a=1 }}'],
  ['an argument of a component', '<Foo @tags={{["a", "b"]}} />', '<Foo @tags={{array "a" "b"}} />'],
  [
    'an object argument of a component',
    '<Foo @post={{{ title: "x" }}} />',
    '<Foo @post={{{ title: "x" }}} />',
  ],
  [
    'an object argument with a space',
    '<Foo @post={{ { title: "x" } }} />',
    '<Foo @post={{ hash title="x" }} />',
  ],
  // Blocks.
  [
    'an array in each',
    '{{#each [1, 2] as |n|}}{{n}}{{/each}}',
    '{{#each (array 1 2) as |n|}}{{n}}{{/each}}',
  ],
  [
    'an object in let',
    '{{#let { a: 1 } as |o|}}{{o.a}}{{/let}}',
    '{{#let (hash a=1) as |o|}}{{o.a}}{{/let}}',
  ],
  [
    'a literal in else if',
    '{{#if a}}x{{else if (eq b [1])}}y{{/if}}',
    '{{#if a}}x{{else if (eq b (array 1))}}y{{/if}}',
  ],
  ['a literal in yield', '{{yield [1] to="inverse"}}', '{{yield (array 1) to="inverse"}}'],
  [
    'a literal in a modifier',
    '<button {{on "click" (fn this.go [1])}}>Go</button>',
    '<button {{on "click" (fn this.go (array 1))}}>Go</button>',
  ],
  [
    'a literal in an attribute',
    '<div class={{join ["a", "b"]}}></div>',
    '<div class={{join (array "a" "b")}}></div>',
  ],
  // Whitespace control.
  ['whitespace control', '{{~foo [1]~}}', '{{~foo (array 1)~}}'],
  ['whitespace control on a whole literal', '{{~[1]~}}', '{{~array 1~}}'],
  [
    'whitespace control on a block',
    '{{~#each [1] as |n|~}}{{n}}{{~/each~}}',
    '{{~#each (array 1) as |n|~}}{{n}}{{~/each~}}',
  ],
  // Triple-stash: one mustache, with "{{{" and "}}}" as its delimiters.
  ['a triple-stash with no literal', '{{{this.html}}}', '{{{this.html}}}'],
  ['an array in a triple-stash', '{{{format [1, 2]}}}', '{{{format (array 1 2)}}}'],
  ['an object in a triple-stash', '{{{format opts={ a: 1 }}}}', '{{{format opts=(hash a=1)}}}'],
  ['a triple-stash with whitespace control', '{{~{this.html}~}}', '{{~{this.html}~}}'],
  ['a triple-stash with braces inside', '{{{ x }}} {a: 1}', '{{{ x }}} {a: 1}'],
  // What stays the same.
  ['text and HTML', '<p class="[x]">[1, 2] {a: 1}</p>', '<p class="[x]">[1, 2] {a: 1}</p>'],
  [
    'an attribute with braces',
    '<div data-x="{ a: 1 }" title="[1]"></div>',
    '<div data-x="{ a: 1 }" title="[1]"></div>',
  ],
  ['brackets in a string', '{{foo "[x]" \'{a: 1}\'}}', '{{foo "[x]" \'{a: 1}\'}}'],
  ['brackets in a string item', '{{foo ["]", "}", "a\\"]b"]}}', '{{foo (array "]" "}" "a\\"]b")}}'],
  // The lexer rule /"(\\["]|[^"])*"/ ends a string at `\"` when no quote comes after it.
  ['a string that ends in a backslash', '{{foo ["a\\"]}}', '{{foo (array "a\\")}}'],
  ['a backslash string as a param', '{{foo "a\\" [1]}}', '{{foo "a\\" (array 1)}}'],
  ['a key with unicode', '{{foo { título: 1 }}}', '{{foo (hash título=1)}}'],
  [
    'a raw block',
    '{{{{raw}}}} {{x [1]}} {{{{/raw}}}}{{y [2]}}',
    '{{{{raw}}}} {{x [1]}} {{{{/raw}}}}{{y (array 2)}}',
  ],
  ['an empty long comment', '{{!--}}{{x [1]}}', '{{!--}}{{x (array 1)}}'],
  ['a short comment', '{{! [1, 2] { a: 1 } }}', '{{! [1, 2] { a: 1 } }}'],
  ['a long comment', '{{!-- {{foo [1]}} { a: 1 } --}}', '{{!-- {{foo [1]}} { a: 1 } --}}'],
  [
    'a long comment with whitespace control',
    '{{~!-- [1] }} --~}}{{x [1]}}',
    '{{~!-- [1] }} --~}}{{x (array 1)}}',
  ],
  ['an escaped mustache', '\\{{foo [1]}}', '\\{{foo [1]}}'],
  ['an escaped backslash', '\\\\{{foo [1]}}', '\\\\{{foo (array 1)}}'],
  ['a path segment', '{{this.[foo bar]}} {{foo.[0]}}', '{{this.[foo bar]}} {{foo.[0]}}'],
  [
    'a path segment in a literal',
    '{{foo [this.[a b], x.[1]]}}',
    '{{foo (array this.[a b] x.[1])}}',
  ],
  ['a hash pair with no literal', '{{foo a=1 b=(bar c=2)}}', '{{foo a=1 b=(bar c=2)}}'],
  ['no mustache', '<h1>Hello</h1>', '<h1>Hello</h1>'],
  ['text with unicode', '<p>é😀</p>{{foo [1]}}', '<p>é😀</p>{{foo (array 1)}}'],
  // Newlines stay where they are, so the line numbers do not change.
  [
    'an object on many lines',
    '{{foo {\n  title: @post.title,\n  count: 1\n}}}',
    '{{foo (hash\n  title=@post.title\n  count=1\n)}}',
  ],
  ['a newline after the colon', '{{foo { a:\n  1 }}}', '{{foo (hash a=\n  1)}}'],
  ['a newline before the colon', '{{foo { a\n: 1 }}}', '{{foo (hash a\n=1)}}'],
  ['an array on many lines', '{{foo [\n  1,\n  2,\n]}}', '{{foo (array\n  1\n  2\n)}}'],
  ['a CRLF line end', '{{foo [\r\n  1,\r\n]}}', '{{foo (array\r\n  1\r\n)}}'],
]

describe('rewriteLiterals', () => {
  it.each(rewrites)('rewrites %s', (_name, template, expected) => {
    expect(rewriteLiterals(template)).toBe(expected)
  })

  it.each(rewrites)('keeps the line count for %s', (_name, template) => {
    expect(lines(rewriteLiterals(template))).toBe(lines(template))
  })

  it('rewrites each mustache of a template', () => {
    const template = [
      '<ul>',
      '  {{#each [1, 2, "c"] as |n|}}',
      '    <li class={{if (eq n 1) "first"}}>{{n}}</li>',
      '  {{/each}}',
      '</ul>',
      '<Foo @post={{hash title="x"}} @tags={{["a"]}} />',
    ].join('\n')
    expect(rewriteLiterals(template)).toBe(
      [
        '<ul>',
        '  {{#each (array 1 2 "c") as |n|}}',
        '    <li class={{if (eq n 1) "first"}}>{{n}}</li>',
        '  {{/each}}',
        '</ul>',
        '<Foo @post={{hash title="x"}} @tags={{array "a"}} />',
      ].join('\n'),
    )
  })

  it('gives the same template again when the template has no literal', () => {
    const template = '{{#each @items as |item|}}{{item.name}}{{/each}}'
    expect(rewriteLiterals(template)).toBe(template)
  })
})

// Each case is [name, template, a part of the message, line, column]. Lines and columns start
// at 1.
const errors: [string, string, string, number, number][] = [
  ['an array with no "]"', '{{foo [1, 2}}', 'This array has no "]"', 1, 7],
  ['an array with no "]" at the end', '{{foo [1, 2', 'This array has no "]"', 1, 7],
  ['an array closed by ")"', '{{foo (bar [1)}}', 'This array has no "]"', 1, 12],
  ['an object with no "}"', '{{foo {a: 1', 'This object has no "}"', 1, 7],
  ['an object closed by "]"', '{{foo [{a: 1]}}', 'This object has no "}"', 1, 8],
  ['a key in quotes', '{{foo { "a": 1 }}}', 'A key in quotes is not supported', 1, 9],
  ['a key in single quotes', "{{foo { 'a': 1 }}}", 'A key in quotes is not supported', 1, 9],
  ['a spread in an object', '{{foo { ...rest }}}', 'A spread ("...") is not supported', 1, 9],
  ['a spread in an array', '{{foo [1, ...rest]}}', 'A spread ("...") is not supported', 1, 11],
  ['a computed key', '{{foo { [k]: 1 }}}', 'A computed key is not supported', 1, 9],
  ['a comma first in an array', '{{foo [, 1]}}', 'A comma must come after a value', 1, 8],
  ['a comma alone', '{{foo [,]}}', 'A comma must come after a value', 1, 8],
  ['two commas in an array', '{{foo [1,, 2]}}', 'Two commas', 1, 10],
  ['two commas in an object', '{{foo { a: 1,, }}}', 'Two commas', 1, 14],
  ['a comma first in an object', '{{foo { , a: 1 }}}', 'A comma must come after a value', 1, 9],
  ['a key with no value', '{{foo { a }}}', 'The key "a" has no value', 1, 9],
  ['a key with no value before a comma', '{{foo { a, b: 1 }}}', 'The key "a" has no value', 1, 9],
  ['a colon with no value', '{{foo { a: }}}', 'The key "a" has no value', 1, 9],
  [
    'an equals sign as the separator',
    '{{foo { a = 1 }}}',
    'Use ":" between a key and its value',
    1,
    11,
  ],
  ['a key two times', '{{foo { a: 1, a: 2 }}}', 'The key "a" occurs two times', 1, 15],
  ['a named value in an array', '{{foo [a=1]}}', 'Unexpected "="', 1, 9],
  [
    'a helper call with no parentheses',
    '{{foo { a: concat "x" }}}',
    'Put a helper call in parentheses',
    1,
    19,
  ],
  ['a string with no end', '{{foo ["a]}}', 'This string has no closing quote', 1, 8],
  ['a sub-expression with no ")"', '{{foo [(bar 1]}}', 'This sub-expression has no ")"', 1, 8],
  ['a key that is not a name', '{{foo { @a: 1 }}}', 'Expected a key', 1, 9],
  ['an error on a later line', '<p>\n  x\n</p>\n  {{foo [1,, 2]}}', 'Two commas', 4, 12],
  ['an error after unicode', '😀{{foo [,]}}', 'A comma must come after a value', 1, 10],
  [
    'a block param named "hash"',
    '{{#each xs as |hash|}}{{foo {a: 1}}}{{/each}}',
    'The block param "hash"',
    1,
    16,
  ],
  [
    'a block param named "array"',
    '<Foo as |x array|>{{foo [1]}}</Foo>',
    'The block param "array"',
    1,
    12,
  ],
]

describe('rewriteLiterals errors', () => {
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
    expect(literalError.message).toContain(`line ${line}, column ${column}`)
  })

  it('is a SyntaxError', () => {
    expect(() => rewriteLiterals('{{foo [1}}')).toThrow(SyntaxError)
  })

  it('accepts a block param named "hash" when the template has no object literal', () => {
    const template = '{{#each xs as |hash|}}{{foo [1]}}{{/each}}'
    expect(rewriteLiterals(template)).toBe('{{#each xs as |hash|}}{{foo (array 1)}}{{/each}}')
  })
})
