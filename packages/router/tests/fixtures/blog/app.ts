// The blog app in Node: Application, a resolver that resolves nothing (Ember makes each route),
// the router of ./router.ts with the location "none", and one controller. It does not render.
import Application from '@ember/application'
import Controller from '@ember/controller'
import type ApplicationInstance from '@ember/application/instance'
import type RouterService from '@ember/routing/router-service'
import Router from './router'

// Ember puts only the query params that a controller has in the URL.
class AboutController extends Controller {
  override queryParams = ['tab']
  tab: string | null = null
}

class Resolver {
  static create() {
    return new this()
  }
  resolve() {
    return undefined
  }
}

export interface BlogApp {
  instance: ApplicationInstance
  /** The router service: `owner.lookup('service:router')`. */
  router: RouterService
  destroy(): void
}

export async function bootBlog(): Promise<BlogApp> {
  const app = Application.create({ autoboot: false, Resolver } as object) as Application
  app.register('router:main', Router)
  app.register('controller:about', AboutController)
  await app.boot()
  const instance = app.buildInstance()
  // Routing only: without rendering, Ember does not need a document (BootOptions in
  // @ember/application/instance.js).
  await instance.boot({ isBrowser: false, shouldRender: false })
  await instance.visit('/')
  const router = instance.lookup('service:router') as RouterService
  return {
    instance,
    router,
    destroy() {
      instance.destroy()
      app.destroy()
    },
  }
}
