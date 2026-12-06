import { describe, expect, it, vi } from 'vitest'
import Application from '@ember/application'
import EmberRouter from '@ember/routing/router'
import { invokeHelper } from '@ember/helper'
import { setOwner } from '@ember/owner'
import { template } from '@ember/template-compiler/runtime'
import { withArgs } from '@veneer-ts/shims'

// An app with an ember-source version outside the range: the first use of a shim stops with a
// clear error, not with a wrong render.
vi.mock('@ember/version', () => ({ VERSION: '7.7.0' }))

class Router extends EmberRouter {
  override location = 'none'
  override rootURL = '/'
}

class Resolver {
  static create() {
    return new this()
  }
  resolve() {
    return undefined
  }
}

describe('withArgs on an ember-source version outside the range', () => {
  it('stops at the first use with the version and the range', async () => {
    const app = Application.create({ autoboot: false, Resolver } as object) as Application
    app.register('router:main', Router)
    await app.boot()
    const instance = app.buildInstance()
    const context = {}
    setOwner(context, instance)
    const Badge = template('<b>{{@label}}</b>')
    try {
      expect(() => invokeHelper(context, withArgs, () => ({ positional: [Badge, {}] }))).toThrow(
        '@veneer-ts/shims supports ember-source >=7.4.0 <7.7.0. This app has ember-source 7.7.0.',
      )
    } finally {
      instance.destroy()
    }
  })
})
