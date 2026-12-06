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
} from './app'
export { applyChanges, type Change } from './changes'
export { unifiedDiff } from './diff'
export { rewriteModule, type ModuleOptions, type ModuleResult } from './module'
export {
  rewriteTemplate,
  TemplateParseError,
  type Helper,
  type Kind,
  type RewriteOptions,
  type Skipped,
  type TemplateResult,
} from './template'
export { addVeneerLiterals, hasVeneerLiterals, removeVeneerLiterals, ViteConfigError } from './vite'
export {
  MARKER,
  packageJsonTest,
  parseWrittenTest,
  templateTest,
  TEST_SCRIPT,
  testPath,
  viteTest,
  type WrittenTest,
} from './written-tests'
