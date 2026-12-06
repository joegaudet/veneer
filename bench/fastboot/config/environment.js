'use strict'

// The config of the classic ember-cli blueprint 7.4.0 (files/config/environment.js).
module.exports = function (environment) {
  const ENV = {
    modulePrefix: 'fastboot-app',
    environment,
    rootURL: '/',
    locationType: 'history',
    EmberENV: {
      EXTEND_PROTOTYPES: false,
      FEATURES: {},
    },
    APP: {},
  }
  return ENV
}
