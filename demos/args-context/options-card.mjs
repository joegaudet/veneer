// The island of step 2. withArgs of @veneer-ts/shims gives each key of `options` to the card as a
// named arg. A change to a tracked key renders the card again. It runs on stock ember-source (the
// shim supports 7.4 to 7.6), so the browser bundle does not need the patched package.
import Component from '@glimmer/component'
import { on } from '@ember/modifier'
import { trackedObject } from '@ember/reactive/collections'
import { template } from '@ember/template-compiler/runtime'
import { withArgs } from '@veneer-ts/shims'
import { Card } from './card.mjs'

export class OptionsCard extends Component {
  static {
    template(
      '<div id="card">{{#let (withArgs Card this.options) as |C|}}<C @extra="x" />{{/let}}</div>' +
        '<button type="button" class="toggle" {{on "click" this.toggle}}>Toggle the size</button>',
      { component: this, scope: () => ({ Card, withArgs, on }) },
    )
  }
  options = trackedObject({ size: 'small', tone: 'info' })
  toggle = () => {
    this.options.size = this.options.size === 'small' ? 'large' : 'small'
  }
}
