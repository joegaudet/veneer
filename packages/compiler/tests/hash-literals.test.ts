import { describe, expect, it } from 'vitest'
import { rewriteLiterals } from '../src/index'

// The hash literals of the Handlebars parser: `(key=value)` in a sub-expression, and
// `{{key=value}}` as a full mustache. The Handlebars parser in ember-source 7.4.2 has them
// (`parseWithoutProcessing` and the grammar rules 22 and 32 in
// node_modules/ember-source/dist/dev/packages/shared-chunks/compiler-BHFFl-fv.js), but Glimmer
// does not: the rewrite gives `(hash key=value)` and `{{hash key=value}}`.
// The examples come from the post "Polaris: What I'm Working On" of Yehuda Katz:
// https://yehudakatz.com/2024/10/28/polaris-what-im-working-on/

const lines = (text: string) => text.split('\n').length

// Each case is [name, template, the template after the rewrite].
const rewrites: [string, string, string][] = [
  // The examples of the post.
  [
    'the sub-expression of the post',
    '{{greet (greeting="Good night" target="sky")}}',
    '{{greet (hash greeting="Good night" target="sky")}}',
  ],
  [
    'the argument of the post',
    '<Greet @greeting={{hello="Hello" target="world"}} />',
    '<Greet @greeting={{hash hello="Hello" target="world"}} />',
  ],
  [
    'the array of hash literals of the post, on many lines',
    [
      '{{greet ',
      '  [',
      '    (greeting="Good night" target="sky")',
      '    (greeting="Good night" target="air")',
      '    (greeting="Good night" target="noises everywhere")',
      '  ]',
      '}}',
    ].join('\n'),
    [
      '{{greet ',
      '  (array',
      '    (hash greeting="Good night" target="sky")',
      '    (hash greeting="Good night" target="air")',
      '    (hash greeting="Good night" target="noises everywhere")',
      '  )',
      '}}',
    ].join('\n'),
  ],
  // A full mustache: the parser reads `{{key=value}}` as a hash literal in each place.
  ['a full mustache in the text', '<p>{{a=1}}</p>', '<p>{{hash a=1}}</p>'],
  ['an attribute', '<div data-x={{a=1}}></div>', '<div data-x={{hash a=1}}></div>'],
  ['spaces in the mustache', '{{ a = 1  b=2 }}', '{{ hash a = 1  b=2 }}'],
  ['whitespace control', '{{~a=1~}}', '{{~hash a=1~}}'],
  ['a full mustache on many lines', '{{\n  a=1\n  b=2\n}}', '{{\n  hash a=1\n  b=2\n}}'],
  // A sub-expression.
  ['a named param', '{{foo a=(b=1)}}', '{{foo a=(hash b=1)}}'],
  ['spaces in the parentheses', '{{foo ( a=1 )}}', '{{foo ( hash a=1 )}}'],
  ['a newline after "("', '{{foo (\n  a=1\n)}}', '{{foo (\n  hash a=1\n)}}'],
  ['nested hash literals', '{{foo (a=(b=(c=1)))}}', '{{foo (hash a=(hash b=(hash c=1)))}}'],
  ['in a sub-expression', '{{foo (bar (a=1) b=(c=2))}}', '{{foo (bar (hash a=1) b=(hash c=2))}}'],
  [
    'in a block',
    '{{#let (a=1) as |o|}}{{o.a}}{{/let}}',
    '{{#let (hash a=1) as |o|}}{{o.a}}{{/let}}',
  ],
  [
    'in each, in an array',
    '{{#each [(a=1) (a=2)] as |o|}}{{o.a}}{{/each}}',
    '{{#each (array (hash a=1) (hash a=2)) as |o|}}{{o.a}}{{/each}}',
  ],
  [
    'in else if',
    '{{#if a}}x{{else if (eq b (c=1))}}y{{/if}}',
    '{{#if a}}x{{else if (eq b (hash c=1))}}y{{/if}}',
  ],
  ['in yield', '{{yield (a=1) to="inverse"}}', '{{yield (hash a=1) to="inverse"}}'],
  [
    'in a modifier',
    '<button {{on "click" (fn this.go (id=1))}}>Go</button>',
    '<button {{on "click" (fn this.go (hash id=1))}}>Go</button>',
  ],
  ['in a triple-stash', '{{{format (a=1)}}}', '{{{format (hash a=1)}}}'],
  // The keys: the characters of a Handlebars ID, ":" too.
  [
    'keys that the parser reads as an ID',
    '{{foo (data-id=1 $b=2 _c=3 d:e=4 true=5 1=6)}}',
    '{{foo (hash data-id=1 $b=2 _c=3 d:e=4 true=5 1=6)}}',
  ],
  ['a key "hash"', '{{foo (hash=1)}}', '{{foo (hash hash=1)}}'],
  ['a key that starts with "else"', '{{elsewhere=1}}', '{{hash elsewhere=1}}'],
  // With the literals of Veneer in the same template.
  [
    'a JavaScript array and object as values',
    '{{foo (a=[1, 2] b={ c: 3 })}}',
    '{{foo (hash a=(array 1 2) b=(hash c=3))}}',
  ],
  ['a template string as a value', '{{foo (a=`x${y}`)}}', '{{foo (hash a=(concat "x" y))}}'],
  ['in an object', '{{foo { a: (b=1) }}}', '{{foo (hash a=(hash b=1))}}'],
  ['in a template string', '{{`${(a=1)}`}}', '{{concat (hash a=1)}}'],
  // What stays the same.
  ['named params with no hash literal', '{{foo a=1 b=(bar c=2)}}', '{{foo a=1 b=(bar c=2)}}'],
  ['a helper call with a named param', '{{foo (bar a=1)}}', '{{foo (bar a=1)}}'],
  ['a call with a path', '{{foo (a.b c=1)}}', '{{foo (a.b c=1)}}'],
  ['a block with named params', '{{#foo a=1}}x{{/foo}}', '{{#foo a=1}}x{{/foo}}'],
  ['an else with "="', '{{#if a}}x{{else=1}}y{{/if}}', '{{#if a}}x{{else=1}}y{{/if}}'],
  ['a data name before "="', '{{@a=1}}', '{{@a=1}}'],
  ['a string before "="', '{{"a"=1}}', '{{"a"=1}}'],
  // Before a space, the lexer reads `true`, `false`, `undefined`, `null` and a number as a value,
  // not as an ID (the order of the rules). Directly before "=", they are keys.
  [
    'a boolean and a space before "="',
    '{{true = 1}} {{foo (null =2)}}',
    '{{true = 1}} {{foo (null =2)}}',
  ],
  ['a number and a space before "="', '{{foo (1 = 2) (-3\n= 4)}}', '{{foo (1 = 2) (-3\n= 4)}}'],
  ['a key that starts with "true"', '{{foo (trueish = 1)}}', '{{foo (hash trueish = 1)}}'],
  // The parser has no hash literal in a triple-stash: Glimmer gives the parse error.
  ['a full triple-stash', '{{{a=1}}}', '{{{a=1}}}'],
  ['text and HTML', '<p>(a=1) {{x}} b=(c=1)</p>', '<p>(a=1) {{x}} b=(c=1)</p>'],
  ['an attribute with text', '<div title="(a=1)"></div>', '<div title="(a=1)"></div>'],
  ['a string', '{{foo "(a=1)" \'{{b=2}}\'}}', '{{foo "(a=1)" \'{{b=2}}\'}}'],
  ['a comment', '{{! (a=1) }}{{!-- {{a=1}} --}}', '{{! (a=1) }}{{!-- {{a=1}} --}}'],
  ['an escaped mustache', '\\{{a=1}}', '\\{{a=1}}'],
  ['a raw block', '{{{{raw}}}}{{a=1}}{{{{/raw}}}}', '{{{{raw}}}}{{a=1}}{{{{/raw}}}}'],
]

describe('hash literals', () => {
  it.each(rewrites)('rewrites %s', (_name, template, expected) => {
    expect(rewriteLiterals(template)).toBe(expected)
  })

  it.each(rewrites)('keeps the line count for %s', (_name, template) => {
    expect(lines(rewriteLiterals(template))).toBe(lines(template))
  })

  it.each(rewrites)('gives the same text on a second pass for %s', (_name, template) => {
    const once = rewriteLiterals(template)
    expect(rewriteLiterals(once)).toBe(once)
  })
})

// The array literals of the post. Commas are optional in Veneer, so the form of the parser works.
describe('array literals in the form of the parser', () => {
  it('rewrites the array argument of the post', () => {
    expect(rewriteLiterals('<Hello @people={{["Tom" "Katie" @person]}} />')).toBe(
      '<Hello @people={{array "Tom" "Katie" @person}} />',
    )
  })

  it('rewrites an array of paths, numbers and sub-expressions', () => {
    expect(rewriteLiterals('{{greet [1 2 3]}} {{foo [@a this.b (c d) [e]]}}')).toBe(
      '{{greet (array 1 2 3)}} {{foo (array @a this.b (c d) (array e))}}',
    )
  })
})
