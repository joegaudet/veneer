// The Ember app of the args and context demo. Only the context sidecar renders it: createContext
// of RFC 1200 (https://github.com/emberjs/rfcs/pull/1200) is in @ember/helper of the patched
// @veneer-ts/ember-source (ember-source/patches/0001), and in no ember-source release yet.
import Application from '@ember/application'
import { createContext } from '@ember/helper'
import Route from '@ember/routing/route'
import EmberRouter from '@ember/routing/router'
import { template } from '@ember/template-compiler/runtime'
import { withArgs } from '@veneer-ts/shims'
import { Card } from './card.mjs'

class Router extends EmberRouter {
  location = 'none'
  rootURL = '/'
}
Router.map(function () {
  this.route('spread', { path: '/context/spread' })
  this.route('theme', { path: '/context/theme' })
  this.route('nested', { path: '/context/nested' })
})

class SpreadRoute extends Route {
  model() {
    return { size: 'small', tone: 'info' }
  }
}

// `value` reads the value of the nearest enclosing Provide, with no argument at each level.
const theme = createContext()
const Toolbar = template('<p>Toolbar: {{theme.value}}</p>', { scope: () => ({ theme }) })
const Menu = template('<p>Menu: {{theme.value}}</p>', { scope: () => ({ theme }) })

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
  app.register('route:spread', SpreadRoute)
  app.register('template:application', template('{{outlet}}'))
  app.register(
    'template:spread',
    template(
      '<div id="spread">{{#let (withArgs Card @model) as |C|}}<C @extra="x" />{{/let}}</div>',
      { scope: () => ({ Card, withArgs }) },
    ),
  )
  app.register(
    'template:theme',
    template('<div id="theme"><theme.Provide @value="dark"><Toolbar /></theme.Provide></div>', {
      scope: () => ({ theme, Toolbar }),
    }),
  )
  app.register(
    'template:nested',
    template(
      '<div id="nested"><theme.Provide @value="dark"><Toolbar />' +
        '<theme.Provide @value="light"><Menu /></theme.Provide></theme.Provide></div>',
      { scope: () => ({ theme, Toolbar, Menu }) },
    ),
  )
  return app
}
