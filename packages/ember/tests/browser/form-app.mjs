// The app of the form test. Node renders it with the real Node host (`createVeneerHost`), and
// Vite bundles the same module for Chromium. The page has one `<ServerForm>` for the function
// `create-comment` of the fixtures.
import Application from '@ember/application'
import EmberRouter from '@ember/routing/router'
import { template } from '@ember/template-compiler/runtime'
import { serverFunction, VeneerService } from '@veneer-ts/ember'
import { ServerForm } from '@veneer-ts/ember/server-form'

class Router extends EmberRouter {
  location = 'none'
  rootURL = '/'
}
Router.map(function () {})

// The client of `create-comment`, as the module of `veneer functions` writes it.
const createComment = serverFunction(
  'create-comment',
  { properties: { 'post-id': {}, body: {} } },
  { properties: { id: {}, body: {} } },
)

class Resolver {
  static create() {
    return new this()
  }
  resolve() {
    return undefined
  }
}

export function createApp(options = {}) {
  const app = Application.create({ autoboot: false, Resolver, ...options })
  app.register('router:main', Router)
  app.register('service:veneer', VeneerService)
  app.register('template:application', template('{{outlet}}'))
  app.register(
    'template:index',
    template(
      '<ServerForm @fn={{createComment}} id="comment" as |form|>' +
        '<input type="hidden" name="post-id" value="1">' +
        '<textarea name="body">{{form.values.body}}</textarea>' +
        '{{#if form.error}}<p class="error">{{form.error.message}}</p>' +
        '<p class="field">{{form.error.fields.body}}</p>{{/if}}' +
        '{{#if form.value}}<p class="value">Comment {{form.value.id}}: {{form.value.body}}</p>{{/if}}' +
        '<button type="submit" disabled={{form.isPending}}>Post</button>' +
        '</ServerForm>',
      { scope: () => ({ ServerForm, createComment }) },
    ),
  )
  return app
}
