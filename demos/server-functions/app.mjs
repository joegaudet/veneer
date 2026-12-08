// The Ember app of the server functions demo: the comments of a post. The sidecar renders it, and
// the browser boots the same module in steps 2 to 4. Step 5 loads no Ember script: the form of
// the server render posts by itself. The templates use the runtime compiler, as the other demos do.
import Application from '@ember/application'
import { getOwner } from '@ember/owner'
import Route from '@ember/routing/route'
import EmberRouter from '@ember/routing/router'
import { template } from '@ember/template-compiler/runtime'
import VeneerService from '@veneer-ts/ember/services/veneer'
import { ServerForm } from '@veneer-ts/ember/server-form'
// The typed module that `veneer functions` writes in the build (build.mjs).
import { createComment } from '../.vercel/server-functions/server-functions.ts'
import { NewComment } from './new-comment.mjs'
import { navFor } from '../nav.mjs'

class Router extends EmberRouter {
  location = 'history'
  rootURL = '/'
}
Router.map(function () {
  this.route('step', { path: '/fn/:n' })
})

// The host gives the post and its comments as props. After a refresh, `props` has the new list,
// and `router.refresh()` runs this hook again.
class StepRoute extends Route {
  model({ n }) {
    const { post, comments } = getOwner(this).lookup('service:veneer').props
    return { post, comments, form: n === '5' }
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

const FORM =
  '<ServerForm @fn={{createComment}} id="comment-form" as |form|>' +
  '<input type="hidden" name="post-id" value={{@model.post.id}}>' +
  '<label for="form-body">New comment</label>' +
  '<textarea id="form-body" name="body">{{form.values.body}}</textarea>' +
  '{{#if form.error}}<ul class="field-error">{{#each-in form.error.fields as |field messages|}}' +
  '<li>{{field}}: {{#each messages as |message|}}{{message}} {{/each}}</li>{{/each-in}}</ul>{{/if}}' +
  '<button type="submit">Post comment</button>' +
  '</ServerForm>'

export function createApp() {
  const app = Application.create({ autoboot: false, Resolver })
  app.register('router:main', Router)
  app.register('service:veneer', VeneerService)
  app.register('route:step', StepRoute)
  app.register('template:application', template(`${navFor('fn', 5)}<main>{{outlet}}</main>`))
  app.register(
    'template:step',
    template(
      '<article><h1>{{@model.post.title}}</h1>' +
        '<h2 id="count">Comments ({{@model.comments.length}})</h2>' +
        '<ul id="comments">{{#each @model.comments as |comment|}}<li>{{comment.body}}</li>{{/each}}</ul>' +
        `{{#if @model.form}}${FORM}{{else}}<NewComment @postId={{@model.post.id}} />{{/if}}` +
        '</article>',
      { scope: () => ({ ServerForm, NewComment, createComment }) },
    ),
  )
  return app
}
