export {
  COMPILER_PACKAGE,
  DEFAULT_FEATURES,
  EMBER_PACKAGE,
  FEATURES,
  planAdopt,
  planDiff,
  planEject,
  UsageError,
  writePlan,
  type AdoptOptions,
  type EjectOptions,
  type Feature,
  type FileChange,
  type Message,
  type Plan,
} from './app.js'
export { applyChanges, type Change } from './changes.js'
export { unifiedDiff } from './diff.js'
export { rewriteModule, type ModuleOptions, type ModuleResult } from './module.js'
export {
  rewriteTemplate,
  TemplateParseError,
  type Helper,
  type Kind,
  type RewriteOptions,
  type Skipped,
  type TemplateResult,
} from './template.js'
export {
  addVeneerLiterals,
  hasVeneerLiterals,
  removeVeneerLiterals,
  ViteConfigError,
} from './vite.js'
export {
  MARKER,
  packageJsonTest,
  parseWrittenTest,
  templateTest,
  TEST_SCRIPT,
  testPath,
  viteTest,
  type WrittenTest,
} from './written-tests.js'
