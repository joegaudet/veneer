// A prototype of the tsserver plugin of `@veneer-ts/glint`. List it in `compilerOptions.plugins`
// of the tsconfig.json. tsserver enables the plugins of the tsconfig before the global plugins
// (`enablePluginsWithOptions` in node_modules/typescript/lib/typescript.js), so this plugin runs
// before @glint/tsserver-plugin, which the Glint VS Code extension gives as a global plugin.
//
// @glint/tsserver-plugin loads @glint/ember-tsc with jiti from the workspace
// (`loadEmberTscFromWorkspace` in @glint/tsserver-plugin/lib/typescript-server-plugin.js). jiti
// keeps the module in the Node.js CommonJS cache ("When enabled, jiti integrates with Node.js
// native CommonJS cache-store", node_modules/jiti/README.md, `moduleCache`). This plugin loads it
// the same way, so it wraps the same `VirtualGtsCode` class.
const { createRequire } = require('node:module')
const path = require('node:path')

module.exports = function init() {
  return {
    create(info) {
      const log = message => info.project.projectService.logger.info(`[Veneer] ${message}`)
      const cwd = info.languageServiceHost.getCurrentDirectory()
      const from = path.join(cwd, 'package.json')
      const requireFromProject = createRequire(from)
      const glintPlugin = requireFromProject.resolve('@glint/tsserver-plugin')
      const { createJiti } = createRequire(glintPlugin)('jiti')
      const emberTscPath = requireFromProject.resolve('@glint/ember-tsc')
      const emberTsc = createJiti(from)(emberTscPath)
      // Node.js 22.12 and later can require() an ES module with no top-level await.
      const { installVeneer } = require(path.join(__dirname, '../../../veneer-glint.mjs'))
      installVeneer(emberTsc.VirtualGtsCode)
      log(`Installed the Veneer rewrite on ${emberTscPath}`)
      return info.languageService
    },
  }
}
