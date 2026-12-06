import EmberRouter from '@ember/routing/router'
import config from 'fastboot-app/config/environment'
import { map } from 'fastboot-app/route-map'

// The router of the classic ember-cli blueprint 7.4.0 (files/app/router.ts), with the shared map.
export default class Router extends EmberRouter {
  location = config.locationType
  rootURL = config.rootURL
}

Router.map(map)
