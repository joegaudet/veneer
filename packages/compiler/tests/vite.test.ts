import { describe, expect, it } from 'vitest'
import type { Plugin } from 'vite'
import { LiteralError } from '../src/index'
import { veneerLiterals } from '../src/vite'

type Handler = Extract<NonNullable<Plugin['transform']>, (...args: never[]) => unknown>

// Calls the transform hook as Vite does. The hook does not use its context.
function transform(plugin: Plugin, code: string, id: string) {
  const hook = plugin.transform
  const handler: Handler | undefined = typeof hook === 'function' ? hook : hook?.handler
  if (!handler) throw new Error('the plugin has no transform hook')
  return handler.call({} as ThisParameterType<Handler>, code, id, {} as Parameters<Handler>[2])
}

describe('veneerLiterals', () => {
  it('runs before the other plugins', () => {
    const plugin = veneerLiterals()
    expect(plugin.name).toBe('veneer:literals')
    expect(plugin.enforce).toBe('pre')
  })

  it('rewrites a .gjs module and gives a source map', () => {
    const code = 'export default <template>{{foo [1, 2]}}</template>;\n'
    const result = transform(veneerLiterals(), code, '/app/components/foo.gjs')
    expect(result).toMatchObject({
      code: 'export default <template>{{foo (array 1 2)}}</template>;\n',
      map: { version: 3, sources: ['/app/components/foo.gjs'] },
    })
  })

  it('rewrites .gts and .hbs modules, with a query or not', () => {
    const plugin = veneerLiterals()
    const gts = 'export default <template>{{foo { a: 1 }}}</template>;'
    expect(transform(plugin, gts, '/app/a.gts?v=123')).toMatchObject({
      code: 'export default <template>{{foo (hash a=1)}}</template>;',
    })
    expect(transform(plugin, '{{foo [1]}}', '/app/templates/index.hbs')).toMatchObject({
      code: '{{foo (array 1)}}',
    })
    expect(transform(plugin, '{{foo [1]}}', '/app/templates/index.hbs?import&raw')).toMatchObject({
      code: '{{foo (array 1)}}',
    })
  })

  it('gives null for other modules and for a module with no literal', () => {
    const plugin = veneerLiterals()
    expect(transform(plugin, 'export const a = [1, { b: 2 }];', '/app/a.js')).toBeNull()
    expect(transform(plugin, '{{foo [1]}}', '/app/a.hbs.js')).toBeNull()
    expect(transform(plugin, '<p>{{this.x}}</p>', '/app/a.hbs')).toBeNull()
  })

  it('passes the importHelpers option to the transform', () => {
    const code = 'export default <template>{{foo [1]}}</template>;'
    expect(transform(veneerLiterals({ importHelpers: true }), code, '/a.gjs')).toMatchObject({
      code: "import { array } from '@ember/helper';export default <template>{{foo (array 1)}}</template>;",
    })
  })

  it('rewrites a hash literal of the post "Polaris: What I\'m Working On"', () => {
    const code = 'export default <template><Foo @options={{(size="large")}} /></template>;'
    expect(transform(veneerLiterals(), code, '/app/a.gjs')).toMatchObject({
      code: 'export default <template><Foo @options={{(hash size="large")}} /></template>;',
    })
  })

  it('rewrites a private name in the template of a class, with a source map', () => {
    const code = [
      "import Component from '@glimmer/component';",
      'export default class Counter extends Component {',
      '  #count = 1;',
      '  <template>{{this.#count}}</template>',
      '}',
    ].join('\n')
    const result = transform(veneerLiterals(), code, '/app/counter.gts')
    expect(result).toMatchObject({
      code: [
        "let __veneer_private_count: (o: any) => any;import Component from '@glimmer/component';",
        'export default class Counter extends Component {',
        '  #count = 1;',
        '  static { __veneer_private_count = (o) => o.#count; } <template>{{(__veneer_private_count this)}}</template>',
        '}',
      ].join('\n'),
      map: { version: 3, sources: ['/app/counter.gts'] },
    })
  })

  it('throws a LiteralError with the line of a private name that is not in a class', () => {
    const run = () => transform(veneerLiterals(), '<p>\n  {{@user.#name}}</p>', '/app/a.hbs')
    expect(run).toThrow(
      'A private name is only in the <template> of a class body. (/app/a.hbs, line 2, column 11)',
    )
  })

  it('throws a LiteralError with the file, line and column', () => {
    const run = () => transform(veneerLiterals(), '<p>\n{{foo { "a": 1 }}}</p>', '/app/a.hbs')
    expect(run).toThrow(LiteralError)
    expect(run).toThrow('(/app/a.hbs, line 2, column 9)')
  })
})
