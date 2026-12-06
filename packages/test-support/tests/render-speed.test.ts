import { describe, expect, it } from 'vitest'
import Component from '@glimmer/component'
import { template } from '@ember/template-compiler/runtime'
import { renderToString } from '@veneer-ts/test-support/ember'

// A small tree: a class component with a getter, a template-only component, a block and #each.
class Row extends Component<{ Args: { label: string; count: number } }> {
  static {
    template('<li class={{if this.many "many"}}>{{@label}}: {{@count}}</li>', { component: this })
  }
  get many() {
    return this.args.count > 1
  }
}
const List = template(
  '<section><h2>{{@title}}</h2><ul>{{#each @rows as |row|}}<Row @label={{row.label}} @count={{row.count}} />{{/each}}</ul></section>',
  { scope: () => ({ Row }) },
)
const rows = Array.from({ length: 10 }, (_, i) => ({ label: `Item ${i}`, count: i }))

const RENDERS = 200
// The bound is for a slow CI machine. A laptop renders this tree in less than 1 ms.
const MAX_MEAN_MS = 10

describe('renderToString speed', () => {
  it(`renders ${RENDERS} times with a mean below ${MAX_MEAN_MS} ms`, () => {
    // One render first, so the mean does not include the first compile of the templates.
    const first = renderToString(List, { args: { title: 'Warm', rows } })
    expect(first).toContain('<li class="many">Item 9: 9</li>')
    const start = performance.now()
    for (let i = 0; i < RENDERS; i += 1) {
      const html = renderToString(List, { args: { title: `List ${i}`, rows } })
      expect(html.startsWith(`<section><h2>List ${i}</h2>`)).toBe(true)
    }
    const mean = (performance.now() - start) / RENDERS
    console.log(`renderToString: mean ${mean.toFixed(3)} ms over ${RENDERS} renders`)
    expect(mean).toBeLessThan(MAX_MEAN_MS)
  })
})
