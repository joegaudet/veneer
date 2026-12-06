import { describe, expect, it } from 'vitest'
import { renderSettled } from '@ember/renderer'
import { trackedObject } from '@ember/reactive/collections'
import { renderLive, renderToString } from '@veneer-ts/test-support/ember'
import { LiteralError, rewriteLiterals, transformModule } from '../src/index'
import { loadModule, type Form } from './support/module'

// `this.#name` in the <template> of a class reads a private field, a private getter or a private
// method of the class. Glimmer cannot read a private name: ember-source 7.4.2 reads the
// property "#name", which is not there, and shows nothing. The transform declares an accessor
// function at the top of the module, `let __veneer_private_name;`, and sets it in a static block
// of the class, `static { __veneer_private_name = (o) => o.#name; }`. Only code in the class
// can read the private name. The template calls the accessor as a helper:
// `(__veneer_private_name this)`. A path below it uses `get`: `(get (...) "a.b")`.

const lines = (...text: string[]) => text.join('\n')

// content-tag removes the indent of a template in the implicit form, so a test of a render
// compares the HTML with no space around each newline.
const flat = (html: string) => html.replace(/\s*\n\s*/g, '')

/** The JavaScript of a class around a template. */
const counter = (members: string, template: string) =>
  lines(
    "import Component from '@glimmer/component';",
    'export default class Counter extends Component {',
    members,
    `  <template>${template}</template>`,
    '}',
  )

describe('this.#name: the rewrite', () => {
  it('reads a private field with an accessor that a static block sets', () => {
    const { code, changed } = transformModule(
      counter('  #count = 2;', '<p>{{this.#count}}</p>'),
      'counter.gjs',
    )
    expect(changed).toBe(true)
    expect(code).toBe(
      lines(
        "let __veneer_private_count;import Component from '@glimmer/component';",
        'export default class Counter extends Component {',
        '  #count = 2;',
        '  static { __veneer_private_count = (o) => o.#count; } <template><p>{{(__veneer_private_count this)}}</p></template>',
        '}',
      ),
    )
  })

  it('reads a path below a private name with get, and imports get', () => {
    const { code } = transformModule(
      counter('  #user = { name: "Ada" };', '{{this.#user.name.length}}'),
      'counter.gjs',
    )
    expect(code).toContain(
      "import { get } from '@ember/helper';let __veneer_private_user;import Component",
    )
    expect(code).toContain('{{(get (__veneer_private_user this) "name.length")}}')
  })

  it('rewrites a private name in each place that takes a value', () => {
    const { code } = transformModule(
      counter(
        '  #items = [];\n  #count = 1;',
        [
          '{{#each this.#items as |item|}}{{item}}{{/each}}',
          '<Child @value={{this.#count}} title={{this.#count}} />',
          '{{format this.#count key=this.#items}}',
          '{{#if (eq this.#count 1)}}one{{else if this.#items}}many{{/if}}',
          '{{yield this.#count}}',
          '{{[this.#count, this.#items.length]}}',
          '{{(count=this.#count)}}',
          '{{`n: ${this.#count}`}}',
          '{{{this.#count}}}',
        ].join('\n'),
      ),
      'counter.gjs',
    )
    const count = '(__veneer_private_count this)'
    const items = '(__veneer_private_items this)'
    expect(code).toContain(`{{#each ${items} as |item|}}`)
    expect(code).toContain(`<Child @value={{${count}}} title={{${count}}} />`)
    expect(code).toContain(`{{format ${count} key=${items}}}`)
    expect(code).toContain(`{{#if (eq ${count} 1)}}one{{else if ${items}}}many{{/if}}`)
    expect(code).toContain(`{{yield ${count}}}`)
    expect(code).toContain(`{{array ${count} (get ${items} "length")}}`)
    expect(code).toContain(`{{(hash count=${count})}}`)
    expect(code).toContain(`{{concat "n: " ${count}}}`)
    expect(code).toContain(`{{{${count}}}}`)
    expect(code).toContain(
      'static { __veneer_private_items = (o) => o.#items; __veneer_private_count = (o) => o.#count; } <template>',
    )
  })

  it('reads a private name of a different object of the class, and a private name below one', () => {
    const { code } = transformModule(
      counter(
        '  #next = null;\n  #count = 1;',
        '{{@other.#count}} {{this.#next.#count}} {{this.#next.a.#count.b}}',
      ),
      'counter.gjs',
    )
    expect(code).toContain('{{(__veneer_private_count @other)}}')
    expect(code).toContain('{{(__veneer_private_count (__veneer_private_next this))}}')
    expect(code).toContain(
      '{{(get (__veneer_private_count (get (__veneer_private_next this) "a")) "b")}}',
    )
  })

  it('keeps the lines, and keeps a private name in text, in a string and in a comment', () => {
    const template = lines(
      '',
      '    <p title="this.#count">this.#count</p>',
      '    {{! this.#count }}{{!-- {{this.#count}} --}}',
      '    {{format \'this.#count\' "this.#count"}}',
      '    {{this.#count}}',
      '  ',
    )
    const source = counter('  #count = 1;', template)
    const { code } = transformModule(source, 'counter.gjs')
    expect(code.split('\n')).toHaveLength(source.split('\n').length)
    expect(code).toContain('<p title="this.#count">this.#count</p>')
    expect(code).toContain('{{! this.#count }}{{!-- {{this.#count}} --}}')
    expect(code).toContain('{{format \'this.#count\' "this.#count"}}')
    expect(code).toContain('    {{(__veneer_private_count this)}}')
  })

  it('gives each class its own accessor', () => {
    const source = lines(
      "import Component from '@glimmer/component';",
      'export class A extends Component {',
      '  #name = "a";',
      '  <template>{{this.#name}}</template>',
      '}',
      'export class B extends Component {',
      '  #name = "b";',
      '  <template>{{this.#name}}</template>',
      '}',
    )
    const { code } = transformModule(source, 'two.gjs')
    expect(code).toContain('let __veneer_private_name, __veneer_private_name_2;')
    expect(code).toContain(
      'static { __veneer_private_name = (o) => o.#name; } <template>{{(__veneer_private_name this)}}',
    )
    expect(code).toContain(
      'static { __veneer_private_name_2 = (o) => o.#name; } <template>{{(__veneer_private_name_2 this)}}',
    )
  })

  it('does not use a name that the module has', () => {
    const source = lines(
      'const __veneer_private_count = 1;',
      'export default class Counter {',
      '  #count = 2;',
      '  <template>{{this.#count}}</template>',
      '}',
    )
    expect(transformModule(source, 'counter.gjs').code).toContain(
      'static { __veneer_private_count_2 = (o) => o.#count; }',
    )
  })

  it('declares the accessor with a type in a .gts module', () => {
    const { code } = transformModule(counter('  #count = 2;', '{{this.#count}}'), 'counter.gts')
    expect(code.split('\n')[0]).toBe(
      "let __veneer_private_count: (o: any) => any;import Component from '@glimmer/component';",
    )
  })

  it('finds the private names of the class: fields, getters, methods, static and accessor names', () => {
    const members = lines(
      '  #a = 1;',
      '  static #b = 2;',
      '  get #c() { return this.#a + 1; }',
      '  #d() { return this.#a; }',
      '  static Inner = class { #e = 1; };',
      '  @tracked accessor #f = 3;',
      "  #g: string = 'g';",
      '  async *#h() {}',
    )
    const used = '{{this.#a}}{{this.#c}}{{this.#d}}{{this.#f}}{{this.#g}}{{this.#h}}'
    expect(() => transformModule(counter(members, used), 'counter.gts')).not.toThrow()
    // `#e` is a name of a different class.
    expect(() => transformModule(counter(members, '{{this.#e}}'), 'counter.gts')).toThrow(
      'The class has no private name "#e".',
    )
  })
})

describe('this.#name: the errors', () => {
  const fails = (source: string, filename: string) => {
    try {
      transformModule(source, filename)
    } catch (error) {
      if (error instanceof LiteralError) return error
      throw error
    }
    throw new Error('expected a LiteralError')
  }

  it('stops at a private name in a template that is not a member of a class', () => {
    const outside = 'A private name is only in the <template> of a class body.'
    expect(() => rewriteLiterals('<p>\n  {{this.#count}}</p>')).toThrow(
      `${outside} (line 2, column 10)`,
    )
    const error = fails(
      lines('const Counter = <template>', '  {{@counter.#count}}', '</template>;'),
      'counter.gjs',
    )
    expect(error.message).toBe(`${outside} (counter.gjs, line 2, column 14)`)
    expect(() => transformModule('{{this.#count}}', 'counter.hbs')).toThrow(outside)
  })

  it('stops at a private name that the class does not declare', () => {
    const error = fails(counter('  #count = 1;', '\n{{this.#cuont}}'), 'counter.gjs')
    expect(error.message).toBe(
      'The class has no private name "#cuont". (counter.gjs, line 5, column 8)',
    )
    expect(error.line).toBe(5)
    expect(fails(counter('  #count = 1;', '{{this.#count-1}}'), 'c.gjs').reason).toBe(
      'The class has no private name "#count-1".',
    )
  })

  const callee =
    'A private name cannot be the name of a helper, a component, a modifier or a block. Give the value a local name first: {{#let this.#name as |name|}}.'
  for (const [label, template] of [
    ['a mustache with arguments', '{{this.#format 1}}'],
    ['a mustache with named arguments', '{{this.#format a=1}}'],
    ['a sub-expression', '{{if (this.#format) 1}}'],
    ['a block', '{{#this.#list}}{{/this.#list}}'],
    ['a component tag', '<this.#Child />'],
    ['a closing component tag', '<div></this.#Child>'],
  ]) {
    it(`stops at a private name as ${label}`, () => {
      expect(
        fails(counter('  #format = 1; #list = 1; #Child = 1;', template), 'c.gjs').reason,
      ).toBe(callee)
    })
  }

  for (const [template, reason] of [
    ['{{this.#}}', 'Expected a name after ".#".'],
    ['{{this.# count}}', 'Expected a name after ".#".'],
    ['{{this .#count}}', 'Expected a path before ".#".'],
    ['{{.#count}}', 'Expected a path before ".#".'],
    [
      '{{this.#count.[a b]}}',
      'A segment in brackets cannot come after a private name. Use get: (get this.#name "a b").',
    ],
  ]) {
    it(`stops at ${template}`, () => {
      expect(fails(counter('  #count = 1;', template), 'c.gjs').reason).toBe(reason)
    })
  }
})

// The registry of the components of a test: a component gives itself to the test in its
// constructor, so that the test can change its state.
const register = () => {
  const instances: { increment(): void }[] = []
  return { instances, add: (instance: { increment(): void }) => instances.push(instance) }
}

for (const form of ['eval', 'scope'] satisfies Form[]) {
  describe(`this.#name in ember-source 7.4.2 (RFC 931, the ${form} form)`, () => {
    it('renders the example of the post: an anonymous class with a private field', async () => {
      const source = lines(
        "import Component from '@glimmer/component';",
        'export default class extends Component {',
        '  #target = "world";',
        '',
        '  <template>',
        '    Hello {{this.#target}}',
        '  </template>',
        '}',
      )
      const exports = await loadModule(source, 'hello.gjs', { form })
      expect(renderToString(exports.default as object).trim()).toBe('Hello world')
    })

    it('renders a private field, getter and method, and the paths below them', async () => {
      const source = lines(
        "import Component from '@glimmer/component';",
        'const Child = <template><i>{{@value}}</i></template>;',
        'const format = (value) => `<${value}>`;',
        'export default class Profile extends Component {',
        "  #user = { name: 'Ada', tags: ['x', 'y'] };",
        '  #items = [1, 2, 3];',
        '  get #title() { return this.#user.name.toUpperCase(); }',
        '  #greet = (name) => `Hello, ${name}`;',
        '  <template>',
        '    <h1>{{this.#title}}</h1>',
        '    <p>{{this.#user.name}} has {{this.#user.tags.length}} tags.</p>',
        '    <ul>{{#each this.#items as |item|}}<li>{{item}}</li>{{/each}}</ul>',
        '    <Child @value={{this.#user.name}} />',
        '    <b>{{format this.#title}}</b>',
        '    {{#let this.#greet as |greet|}}{{greet "Bob"}}{{/let}}',
        '  </template>',
        '}',
      )
      const exports = await loadModule(source, 'profile.gjs', { form })
      expect(flat(renderToString(exports.default as object))).toBe(
        '<h1>ADA</h1><p>Ada has 2 tags.</p><ul><li>1</li><li>2</li><li>3</li></ul><i>Ada</i><b>&lt;ADA&gt;</b>Hello, Bob',
      )
    })

    it('renders a private name in a hash literal, an array literal and a template string', async () => {
      const source = counter(
        "  #name = 'Ada';\n  #count = 2;",
        '{{#let (name=this.#name) [this.#count, 3] as |user list|}}{{user.name}} {{list.length}}{{/let}} {{`${this.#name}: ${this.#count}`}}',
      )
      const exports = await loadModule(source, 'counter.gjs', { form })
      expect(renderToString(exports.default as object)).toBe('Ada 2 Ada: 2')
    })

    it('reads a private name of a different object of the class', async () => {
      const source = lines(
        "import Component from '@glimmer/component';",
        'export class Secret {',
        '  #value;',
        '  constructor(value) { this.#value = value; }',
        '  static Show = class extends Component {',
        '    <template>{{@secret.#value}}</template>',
        '  };',
        '}',
      )
      const exports = await loadModule(source, 'secret.gjs', { form })
      const Secret = exports.Secret as { new (value: string): object; Show: object }
      expect(renderToString(Secret.Show, { args: { secret: new Secret('s3cret') } })).toBe('s3cret')
    })

    it('renders again after a change of the tracked state that a private getter reads', async () => {
      const source = lines(
        "import Component from '@glimmer/component';",
        "import { tracked } from '@glimmer/tracking';",
        'export default class Counter extends Component {',
        '  @tracked count = 1;',
        '  constructor(owner, args) { super(owner, args); args.register(this); }',
        '  get #double() { return this.count * 2; }',
        '  get #label() { return this.args.state.label.toUpperCase(); }',
        '  increment() { this.count += 1; }',
        '  <template><p>{{this.#label}}: {{this.#double}}</p></template>',
        '}',
      )
      const Counter = (await loadModule(source, 'counter.gjs', { form })).default as object
      const { instances, add } = register()
      const state = trackedObject({ label: 'double' })
      const live = renderLive(Counter, { args: { register: add, state } })
      try {
        expect(live.html()).toBe('<p>DOUBLE: 2</p>')
        instances[0]!.increment()
        await renderSettled()
        expect(live.html()).toBe('<p>DOUBLE: 4</p>')
        state.label = 'twice'
        await renderSettled()
        expect(live.html()).toBe('<p>TWICE: 4</p>')
      } finally {
        live.destroy()
      }
    })

    it('renders again after a change of a tracked value in a private field', async () => {
      const source = lines(
        "import Component from '@glimmer/component';",
        "import { tracked } from '@glimmer/tracking';",
        'export default class Counter extends Component {',
        '  #count = tracked(1);',
        '  constructor(owner, args) { super(owner, args); args.register(this); }',
        '  increment() { this.#count.value += 1; }',
        '  <template><p>{{this.#count.value}}</p></template>',
        '}',
      )
      const Counter = (await loadModule(source, 'counter.gts', { form })).default as object
      const { instances, add } = register()
      const live = renderLive(Counter, { args: { register: add } })
      try {
        expect(live.html()).toBe('<p>1</p>')
        instances[0]!.increment()
        await renderSettled()
        expect(live.html()).toBe('<p>2</p>')
      } finally {
        live.destroy()
      }
    })
  })
}

describe('this.#name in stock ember-source 7.4.2', () => {
  // The parser reads ".#" as a separator (PRIVATE_SEP) and keeps "#count" as the path segment.
  // Glimmer then reads a property with the name "#count", which is not there.
  it('shows nothing, with no error', async () => {
    const source = counter(
      "  #count = 2;\n  count = 'public';",
      '<p>[{{this.#count}}] [{{this.count}}]</p>',
    )
    const exports = await loadModule(source, 'counter.gjs', { form: 'eval', veneer: false })
    expect(renderToString(exports.default as object)).toBe('<p>[] [public]</p>')
  })
})

describe('@tracked accessor #name in ember-source 7.4.2', () => {
  // `tracked` of ember-source 7.4.2 supports only the decorators of TypeScript and Babel:
  // (target, key, descriptor). A TC39 decorator gives (value, context), and `tracked` reads it
  // as the standalone form `tracked(initialValue, options)`: it gives a TrackedValue, not the
  // accessor. dist/dev/packages/shared-chunks/tracked-B_lHjr0V.js, `function tracked`.
  it('does not work: the field shows the wrong value', async () => {
    const source = counter('  @tracked accessor #count = 2;', '<p>{{this.#count}}</p>').replace(
      "import Component from '@glimmer/component';",
      "import Component from '@glimmer/component';\nimport { tracked } from '@glimmer/tracking';",
    )
    const exports = await loadModule(source, 'counter.gjs', { form: 'eval', decorators: 'tc39' })
    expect(renderToString(exports.default as object)).toBe('<p>[object Object]</p>')
  })
})
