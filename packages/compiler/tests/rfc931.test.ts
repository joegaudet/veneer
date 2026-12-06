import { describe, expect, it } from 'vitest'
import { renderToString } from '@veneer-ts/test-support/ember'
import { loadModule, type Form } from './support/module'

// RFC 931 (https://github.com/emberjs/rfcs/blob/main/text/0931-template-compiler-api.md) gives
// two forms of `template()` from '@ember/template-compiler': the explicit form, with a `scope`
// function that gives the names of the module, and the implicit form, with an `eval` function
// that reads them. The Veneer transform runs before both: the template that `template()` gets is
// stock Glimmer. The examples come from the post "Polaris: What I'm Working On" (Yehuda Katz).
const module = [
  "import Component from '@glimmer/component';",
  'const Show = <template>{{#each-in @options as |key value|}}[{{key}}={{value}}]{{/each-in}}</template>;',
  'const List = <template>{{#each @items as |item|}}<li>{{item}}</li>{{/each}}</template>;',
  'export default class Polaris extends Component {',
  "  #person = 'Yehuda';",
  '  <template>',
  '    <Show @options={{greeting="Good night" target="sky"}} />',
  '    <p>{{size="large"}}</p>',
  '    {{#let (size="large" color="red") as |o|}}{{o.size}}/{{o.color}}{{/let}}',
  '    <ul><List @items={{["Tom" "Katie" this.#person]}} /></ul>',
  '    {{#let (name=@name tags=[1, 2] nested=(deep=true)) as |o|}}{{o.name}} {{o.tags.length}} {{o.nested.deep}}{{/let}}',
  '    {{#let { title: `Hi ${@name}` } as |o|}}{{o.title}}{{/let}}',
  '  </template>',
  '}',
].join('\n')

// content-tag removes the indent of a template in the implicit form, so the test compares the
// HTML with no space around each newline.
const flat = (text: string) => text.replace(/\s*\n\s*/g, '')

for (const form of ['scope', 'eval'] satisfies Form[]) {
  describe(`the rewrite in the ${form} form of RFC 931`, () => {
    it('renders hash literals, array literals, objects and template strings', async () => {
      const exports = await loadModule(module, 'polaris.gjs', { form })
      const result = flat(renderToString(exports.default as object, { args: { name: 'Ada' } }))
      expect(result).toBe(
        [
          '[greeting=Good night][target=sky]',
          // An object shows no text, as `{{hash size="large"}}` shows no text.
          '<p></p>',
          'large/red',
          '<ul><li>Tom</li><li>Katie</li><li>Yehuda</li></ul>',
          'Ada 2 true',
          'Hi Ada',
        ].join(''),
      )
    })

    it('fails in stock Glimmer with no Veneer transform', async () => {
      const stock = [
        'export default <template>',
        '  {{#let (size="large") as |o|}}{{o.size}}{{/let}}',
        '</template>;',
      ].join('\n')
      await expect(loadModule(stock, 'stock.gjs', { form, veneer: false })).rejects.toThrow(
        'this[node.type] is not a function',
      )
      const veneer = await loadModule(stock, 'stock.gjs', { form })
      expect(flat(renderToString(veneer.default as object))).toBe('large')
    })
  })
}
