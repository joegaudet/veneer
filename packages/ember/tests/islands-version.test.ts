import { afterEach, describe, expect, it, vi } from 'vitest'
import Application from '@ember/application'
import type ApplicationInstance from '@ember/application/instance'
import Component from '@glimmer/component'
import { template } from '@ember/template-compiler/runtime'
import { islandMarkup } from '@veneer-ts/ssr'
import { bootIslands } from '@veneer-ts/ember'
import { openPage, type Page } from './support/dom'
import { harnessEnv } from './support/harness-env'
import { IslandHarness } from './support/harnesses'
import { componentTree, node } from './support/render-tree'

// A version of Ember that the island name shim does not support.
vi.mock('@ember/version', () => ({ VERSION: '7.5.0' }))

class Card extends Component<{ Args: { title: string } }> {
  static {
    template('<article>{{@title}}</article>', { component: this })
  }
}

class Resolver {
  static create() {
    return new this()
  }
  resolve() {
    return undefined
  }
}

let page: Page | undefined
let owner: ApplicationInstance | undefined
afterEach(async () => {
  owner?.destroy()
  owner = undefined
  await page?.close()
  page = undefined
})

describe('bootIslands on a version that the island name shim does not support', () => {
  it('renders the islands, and Ember gives the root name "{ROOT}"', async () => {
    page = openPage(islandMarkup({ name: 'Card', props: { title: 'Hi' }, body: '' }))
    const app = Application.create({ autoboot: false, Resolver }) as Application
    await app.boot()
    owner = app.buildInstance()
    const handle = bootIslands({ islands: { Card }, owner })
    const card = await new IslandHarness(harnessEnv(page)).named('Card')
    await card.content.should.equal('Hi')
    // The name of ember-source 7.4.2 without the shim: see src/island-names.ts.
    expect(componentTree(owner)).toEqual([node('{ROOT}')])
    handle.destroy()
  })
})
