// Loads a .gjs or .gts module after the Veneer transform, as an app build does: content-tag
// changes each <template> to a call of `template()` (RFC 931:
// https://github.com/emberjs/rfcs/blob/main/text/0931-template-compiler-api.md), esbuild removes
// the types and compiles the decorators, and the runtime template compiler of ember-source 7.4.2
// compiles each template when the module runs.
//
// esbuild API: https://esbuild.github.io/api/#transform and
// https://esbuild.github.io/content-types/#tsconfig-json
import { Preprocessor } from 'content-tag'
import { transform } from 'esbuild'
import * as templateCompiler from '@ember/template-compiler'
import * as helper from '@ember/helper'
import * as tracking from '@glimmer/tracking'
import Component from '@glimmer/component'
import { transformModule } from '../../src/index'

/**
 * The two forms of RFC 931. `eval`: the implicit form that content-tag writes,
 * `template(text, { component: this, eval() { return eval(arguments[0]) } })`. `scope`: the
 * explicit form, `template(text, { component: this, scope: () => ({ name }) })`, with the names
 * of the module that the template uses, as babel-plugin-ember-template-compilation writes it.
 */
export type Form = 'eval' | 'scope'

/**
 * The decorators of the module. `legacy`: the decorators of TypeScript
 * (`experimentalDecorators`), which `@tracked` of ember-source 7.4.2 supports. `tc39`: the
 * decorators of the TC39 proposal.
 */
export type Decorators = 'legacy' | 'tc39'

export interface LoadOptions {
  form: Form
  decorators?: Decorators
  /** `false` loads the module with no Veneer transform, as stock Ember does. */
  veneer?: boolean
}

/** The modules that a test module can import. */
const MODULES: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  '@ember/template-compiler': templateCompiler,
  '@ember/helper': helper,
  '@glimmer/tracking': tracking,
  '@glimmer/component': { default: Component },
}

/** Transforms the module with `transformModule`, then loads it. Gives its exports. */
export async function loadModule(
  source: string,
  filename: string,
  options: LoadOptions,
): Promise<Record<string, unknown>> {
  const veneer = options.veneer === false ? source : transformModule(source, filename).code
  const script =
    options.form === 'eval'
      ? new Preprocessor().process(veneer, { filename }).code
      : explicitScope(veneer, filename)
  const decorators = options.decorators ?? 'legacy'
  const { code } = await transform(script, {
    loader: 'ts',
    format: 'esm',
    target: 'es2022',
    tsconfigRaw: {
      compilerOptions: {
        experimentalDecorators: decorators === 'legacy',
        // With the legacy decorators, a field is an assignment in the constructor, so the
        // accessor that `@tracked` defines on the prototype stays.
        useDefineForClassFields: decorators === 'tc39',
        // Keep each import: a template uses names that the JavaScript does not use.
        verbatimModuleSyntax: true,
      },
    },
  })
  return run(code)
}

/** Changes each <template> of the module to the explicit form of RFC 931. */
function explicitScope(code: string, filename: string): string {
  const templates = new Preprocessor().parse(code, { filename })
  // The names come from the JavaScript only: a template can have "let" (`{{#let}}`) in it.
  let script = code
  for (const { range } of templates) {
    const start = range.startUtf16Codepoint
    const end = range.endUtf16Codepoint
    script = script.slice(0, start) + ' '.repeat(end - start) + script.slice(end)
  }
  const names = moduleNames(script)
  let result = ''
  let at = 0
  for (const parsed of templates) {
    const start = parsed.range.startUtf16Codepoint
    const end = parsed.range.endUtf16Codepoint
    const used = names.filter(name =>
      new RegExp(`(?<![\\w$.@#-])${name.replace(/\$/g, '\\$')}(?![\\w$-])`).test(parsed.contents),
    )
    const scope = `scope: () => ({ ${used.join(', ')} })`
    const text = JSON.stringify(parsed.contents)
    const call =
      parsed.type === 'class-member'
        ? `static { template(${text}, { component: this, ${scope} }); }`
        : `template(${text}, { ${scope} })`
    result += code.slice(at, start) + call
    at = end
  }
  return `import { template } from '@ember/template-compiler';\n${result}${code.slice(at)}`
}

/** The names that the module imports or declares at its top level. */
function moduleNames(code: string): string[] {
  const names: string[] = []
  const imports = /\bimport\s+([^'";]*?)\s+from\s*['"][^'"]*['"]/g
  for (let match = imports.exec(code); match; match = imports.exec(code)) {
    names.push(...importNames(match[1]!).map(([, local]) => local))
  }
  // The declaration of the accessors comes after the imports on the first line.
  const lets = /(?<![\w$.])let\s+([^;]+);/g
  for (let match = lets.exec(code); match; match = lets.exec(code)) {
    for (const part of match[1]!.split(',')) names.push(/^\s*([\w$]+)/.exec(part)![1]!)
  }
  const declarations = /^(?:export\s+)?(?:const|let|class|function)\s+([\w$]+)/gm
  for (let match = declarations.exec(code); match; match = declarations.exec(code)) {
    names.push(match[1]!)
  }
  return names
}

/** The [imported, local] names of an import clause: `A, { b, c as d }`. */
function importNames(clause: string): [string, string][] {
  const names: [string, string][] = []
  const head = /^([\w$]+)/.exec(clause)
  if (head) names.push(['default', head[1]!])
  const braces = /\{([^}]*)\}/.exec(clause)
  for (const part of braces ? braces[1]!.split(',') : []) {
    const spec = /^\s*([\w$]+)(?:\s+as\s+([\w$]+))?\s*$/.exec(part)
    if (spec) names.push([spec[1]!, spec[2] ?? spec[1]!])
  }
  return names
}

/**
 * Runs the JavaScript of a module that esbuild wrote. Each import becomes a parameter of a
 * function with the same name, so the `eval` of the implicit form sees it.
 */
function run(code: string): Record<string, unknown> {
  const names: string[] = []
  const values: unknown[] = []
  const body = code
    .replace(/^import\s+([^;]*?)\s+from\s+"([^"]+)";$/gm, (_text, clause: string, from: string) => {
      const exports = MODULES[from]
      if (!exports) throw new Error(`The test module imports "${from}". Add it to MODULES.`)
      for (const [imported, local] of importNames(clause)) {
        names.push(local)
        values.push(exports[imported])
      }
      return ''
    })
    .replace(/^export default /m, '__exports.default = ')
    .replace(/^export \{([^}]*)\};$/m, (_text, list: string) =>
      list
        .split(',')
        .map(part => /^\s*([\w$]+)(?:\s+as\s+([\w$]+))?\s*$/.exec(part)!)
        .map(([, local, exported]) => `__exports[${JSON.stringify(exported ?? local)}] = ${local};`)
        .join('\n'),
    )
  const exports: Record<string, unknown> = {}
  new Function('__exports', ...names, `"use strict";\n${body}`)(exports, ...values)
  return exports
}
