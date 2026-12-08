// The browser entry of the server functions test: one component that calls `createComment` of
// the module that `veneer functions` wrote, with `serverAction`.
import { fn, hash } from '@ember/helper'
import { on } from '@ember/modifier'
import { renderComponent } from '@ember/renderer'
import { template } from '@ember/template-compiler/runtime'
import { serverAction } from '@veneer-ts/ember'
import { createComment } from 'veneer:server-functions'

const NewComment = template(
  '{{#let (serverAction createComment) as |post|}}' +
    '<button id="post" type="button" disabled={{post.isPending}} ' +
    '{{on "click" (fn post.run (hash postId=1 body="Hi"))}}>Post</button>' +
    '<button id="empty" type="button" ' +
    '{{on "click" (fn post.run (hash postId=1 body=""))}}>Post empty</button>' +
    '{{#if post.error}}<p class="error">{{post.error.message}}</p>' +
    '<p class="field">{{post.error.fields.body}}</p>{{/if}}' +
    '{{#if post.value}}<p class="value">Comment {{post.value.id}}: {{post.value.body}}</p>{{/if}}' +
    '{{/let}}',
  { scope: () => ({ serverAction, createComment, on, fn, hash }) },
)

renderComponent(NewComment, { into: globalThis.document.getElementById('app') })
globalThis.rendered = true
