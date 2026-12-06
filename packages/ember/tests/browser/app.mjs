// The app of the browser test. Node renders it on the server, and Vite bundles the same module
// for Chromium. The templates use the runtime compiler, as the other tests do.
import Application from '@ember/application'
import EmberRouter from '@ember/routing/router'
import Component from '@glimmer/component'
import { concat } from '@ember/helper'
import { on } from '@ember/modifier'
import { trackedObject } from '@ember/reactive/collections'
import { template } from '@ember/template-compiler/runtime'
import { Head } from '@veneer-ts/ember'

// The server boots with `isBrowser: false`, so Ember uses the 'none' location there.
class Router extends EmberRouter {
  location = 'history'
  rootURL = '/'
}
Router.map(function () {})

class Counter extends Component {
  static {
    template(
      '<Head @title={{concat "Count " this.state.count}} />' +
        '<button type="button" {{on "click" this.add}}>Count {{this.state.count}}</button>',
      { component: this, scope: () => ({ Head, concat, on }) },
    )
  }
  state = trackedObject({ count: 0 })
  add = () => {
    this.state.count += 1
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

export function createApp() {
  const app = Application.create({ autoboot: false, Resolver })
  app.register('router:main', Router)
  app.register('template:application', template('<main>{{outlet}}</main>'))
  app.register(
    'template:index',
    template('<h1>Home</h1><p>Hello {{if true "there"}}</p><Counter />', {
      scope: () => ({ Counter }),
    }),
  )
  return app
}
