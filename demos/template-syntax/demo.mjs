// The component of the template syntax demo. Its template is the output of `rewriteLiterals` for
// TEMPLATE (source.mjs), as the Vite plugin of @veneer-ts/compiler gives it to Ember in an app.
// The build runs the compiler, so the browser does not load it.
import Component from '@glimmer/component'
import { concat } from '@ember/helper'
import { on } from '@ember/modifier'
import { trackedObject } from '@ember/reactive/collections'
import { template } from '@ember/template-compiler/runtime'
import generated from './generated.json'

const Tags = template('<p>Tags: {{#each @tags as |tag i|}}{{if i ", "}}{{tag}}{{/each}}</p>')
const Greet = template('<p>Hello {{@to.name}} ({{@to.lang}})</p>')
const Badge = template('<p class="badge">{{@label}}</p>')

export class SyntaxDemo extends Component {
  static {
    template(
      `<div id="result">${generated.compiled}</div>` +
        '<button type="button" class="add" {{on "click" this.add}}>Add one</button>',
      { component: this, scope: () => ({ Tags, Greet, Badge, concat, on }) },
    )
  }
  state = trackedObject({ count: this.args.count ?? 3 })
  add = () => {
    this.state.count += 1
  }
}
