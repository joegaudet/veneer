// The browser entry of the server functions test: an app with the Veneer service and one route.
// The route shows the prop `comments`, and a component calls `createComment` of the module that
// `veneer functions` wrote, with `serverAction`. The function asks for a refresh, so the route
// shows the new prop with no reload.
import Application from '@ember/application'
import { fn, hash } from '@ember/helper'
import { on } from '@ember/modifier'
import { getOwner } from '@ember/owner'
import Route from '@ember/routing/route'
import EmberRouter from '@ember/routing/router'
import { template } from '@ember/template-compiler/runtime'
import { serverAction } from '@veneer-ts/ember'
// The path of the app tree of the addon: the service and the client must share one link.
import VeneerService from '@veneer-ts/ember/services/veneer'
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

class Router extends EmberRouter {
  location = 'none'
  rootURL = '/'
}
Router.map(function () {})

class IndexRoute extends Route {
  model() {
    return { comments: getOwner(this).lookup('service:veneer').take('comments') }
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

const app = Application.create({ autoboot: false, Resolver, rootElement: '#app' })
app.register('router:main', Router)
app.register('service:veneer', VeneerService)
app.register('route:index', IndexRoute)
app.register('template:application', template('{{outlet}}'))
app.register(
  'template:index',
  template('<p class="comments">{{@model.comments}}</p><NewComment />', {
    scope: () => ({ NewComment }),
  }),
)
// `Application#visit` boots the app and an instance, then visits the URL
// (ember-source 7.4.2, dist/dev/packages/@ember/application/index.js, `visit`).
app.visit('/').then(
  () => (globalThis.rendered = true),
  error => (globalThis.rendered = String(error?.stack ?? error)),
)
