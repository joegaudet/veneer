// The component of steps 2 to 4. It calls the typed `createComment` with `serverAction`: the
// block gets `run`, `isPending`, `error` and `value`. The host asks for a refresh, so the list of
// the page updates before `run` ends.
import Component from '@glimmer/component'
import { fn, hash } from '@ember/helper'
import { on } from '@ember/modifier'
import { trackedObject } from '@ember/reactive/collections'
import { template } from '@ember/template-compiler/runtime'
import { serverAction } from '@veneer-ts/ember'
import { createComment } from '../.vercel/server-functions/server-functions.ts'

export class NewComment extends Component {
  static {
    template(
      '{{#let (serverAction createComment) as |post|}}' +
        '<label for="body">New comment</label>' +
        '<textarea id="body" {{on "input" this.type}}></textarea>' +
        '<button type="button" id="post" class="add" disabled={{post.isPending}}' +
        ' {{on "click" (fn post.run (hash postId=@postId body=this.draft.body))}}>Post comment</button>' +
        '<p class="label">isPending: {{if post.isPending "true" "false"}}</p>' +
        '{{#if post.error}}<p id="error">{{post.error.message}}</p>' +
        '<ul id="fields">{{#each-in post.error.fields as |field messages|}}' +
        '<li>{{field}}: {{#each messages as |message|}}{{message}} {{/each}}</li>{{/each-in}}</ul>{{/if}}' +
        '{{#if post.value}}<p id="value">Comment {{post.value.id}}: {{post.value.body}}</p>{{/if}}' +
        '{{/let}}',
      { component: this, scope: () => ({ serverAction, createComment, fn, hash, on }) },
    )
  }
  draft = trackedObject({ body: '' })
  type = event => {
    this.draft.body = event.target.value
  }
}
