// `node --import @veneer-ts/ssr/register app.js`: installs the hooks that resolve the bare Ember
// names to ember-source. ember-source must be a dependency of the app in the current directory.
import { register } from 'node:module'
import { pathToFileURL } from 'node:url'
import type { HookData } from './hooks.js'

const data: HookData = { base: pathToFileURL(`${process.cwd()}/`).href }
register(new URL('./hooks.js', import.meta.url), { data })
