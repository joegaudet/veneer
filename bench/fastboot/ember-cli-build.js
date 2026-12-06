'use strict'

// The build of the classic ember-cli blueprint (@ember-tooling/classic-build-app-blueprint
// 7.4.0, files/ember-cli-build.js), with one change: the app tree also has the shared files of
// the benchmark (../shared: the components, the route templates, the route map and the data).
// `trees.app` is an option of EmberApp: ember-cli 7.4.0, lib/broccoli/ember-app.js.
const EmberApp = require('ember-cli/lib/broccoli/ember-app')
const MergeTrees = require('broccoli-merge-trees')

module.exports = function (defaults) {
  const app = new EmberApp(defaults, {
    trees: { app: new MergeTrees(['app', '../shared']) },
  })
  return app.toTree()
}
