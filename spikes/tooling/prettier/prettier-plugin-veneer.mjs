// A prototype of `prettier-plugin-veneer`. It formats the Veneer forms in .hbs templates and in the
// <template> of .gjs/.gts files (with prettier-plugin-ember-template-tag), and keeps the Veneer
// syntax.
//
// How it works (Prettier 3.10.2):
// - Prettier finds a parser by name with `findLast` over the plugins
//   (`getParserPluginByParserName` in node_modules/prettier/index.mjs), so a plugin after the
//   built-in plugins can give its own `glimmer` parser. prettier-plugin-ember-template-tag formats
//   each <template> with `textToDoc(text, { ...options, parser: 'glimmer' })`
//   (upstream/prettier-plugin-ember-template-tag/src/printers/print.ts, `printTemplateContent`),
//   so it gets this parser too.
// - `parser.preprocess(text, options)` gives the text that Prettier parses and prints, and Prettier
//   sets `options.originalText` to it (`parse7` in node_modules/prettier/index.mjs; documented at
//   https://prettier.io/docs/plugins#parsers). The preprocess step is the Veneer rewrite to stock
//   Glimmer (`(array)`, `(hash)`, `(concat)`).
// - The parse step is the stock glimmer parser (`parsers.glimmer` of `prettier/plugins/glimmer`).
//   Then it marks each node that the rewrite made, from the source map of the rewrite.
// - The printer is the stock glimmer printer (`printers.glimmer`), with a different `print` for
//   the marked nodes: it prints `[a, b]`, `[a b]`, `{ k: v }`, `(k=v)`, `{{k=v}}` and `` `a${b}` ``
//   from the stock AST.
import { doc } from 'prettier'
import { parsers as glimmerParsers, printers as glimmerPrinters } from 'prettier/plugins/glimmer'
import { transformModule, mapper } from '../shared/veneer-map.mjs'

const { group, indent, softline, line, join } = doc.builders
const stockParser = glimmerParsers.glimmer
const stockPrinter = glimmerPrinters.glimmer

// Veneer reads `this.#name` only in a class template, with `transformModule`. A template that
// Prettier formats is only template text, so the prototype hides each `.#` from the rewrite with a
// letter that Glimmer and Veneer read as a part of a name. The printer writes "#" again.
const MASK = 'ǂ' // "ǂ"
const PRIVATE = /\.#(?=[\p{ID_Start}$_])/gu

const VENEER = Symbol('veneer')

function preprocess(text, options) {
  if (text.includes(MASK)) throw new Error(`prettier-plugin-veneer: the template has "${MASK}".`)
  const masked = text.replace(PRIVATE, `.${MASK}`)
  const result = transformModule(masked, 'template.hbs')
  if (!result.changed) {
    options[VENEER] = null
    return masked
  }
  options[VENEER] = { source: masked, ...mapper(masked, result.code, result.map) }
  return result.code
}

function parse(text, options) {
  const ast = stockParser.parse(text, options)
  const veneer = options[VENEER]
  if (veneer) mark(ast, veneer)
  return ast
}

/** Marks each node that the rewrite made, with the Veneer form of the source. */
function mark(node, veneer) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const child of node) mark(child, veneer)
    return
  }
  if (typeof node.type !== 'string') return
  const sourceChar = offset => veneer.source[veneer.toSourceStart(offset)]
  if (
    (node.type === 'SubExpression' || node.type === 'MustacheStatement') &&
    node.path?.type === 'PathExpression' &&
    ['array', 'hash', 'concat'].includes(node.path.original) &&
    !veneer.isSame(node.path.loc.start.offset, node.path.loc.end.offset)
  ) {
    const char = sourceChar(node.path.loc.start.offset)
    const helper = node.path.original
    let form
    if (helper === 'array') form = char === '[' ? 'array' : null
    else if (helper === 'concat') form = char === '`' ? 'template' : null
    else form = char === '{' ? 'object' : node.type === 'SubExpression' ? 'paren-hash' : 'mustache-hash'
    if (form) {
      let commas = true
      if (form === 'array' && node.params.length >= 2) {
        const from = veneer.toSourceStart(node.path.loc.start.offset)
        commas = hasTopLevelComma(veneer.source, from)
      }
      node[VENEER] = { form, commas }
    }
  }
  if (node.type === 'StringLiteral' && sourceChar(node.loc.start.offset) === '`') {
    node[VENEER] = { form: 'template' }
  }
  for (const key of Object.keys(node)) {
    if (key !== 'loc' && key !== 'path') mark(node[key], veneer)
    else if (key === 'path') mark(node.path, veneer)
  }
}

/** True when the array literal that opens at `open` ("[") has a comma between its items. */
function hasTopLevelComma(source, open) {
  let depth = 0
  for (let i = open; i < source.length; i += 1) {
    const char = source[i]
    if (char === '"' || char === "'" || char === '`') {
      const close = source.indexOf(char, i + 1)
      if (close < 0) return false
      i = close
    } else if ('[({'.includes(char)) depth += 1
    else if ('])}'.includes(char)) {
      depth -= 1
      if (depth === 0) return false
    } else if (char === ',' && depth === 1) return true
  }
  return false
}

/** The text of a template string part: escape "`", "${" and "\" (Veneer README, "Escapes"). */
const templateText = text => text.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${')

function printVeneer(path, options, print) {
  const { node } = path
  const { form, commas } = node[VENEER]
  if (node.type === 'StringLiteral') return ['`', templateText(node.value), '`']
  const params = () => path.map(print, 'params')
  const pairs = separator =>
    path.map(pair => [pair.node.key, separator, print('value')], 'hash', 'pairs')
  let body
  switch (form) {
    case 'array':
      body = group(['[', indent([softline, join(commas ? [',', line] : line, params())]), softline, ']'])
      break
    case 'object': {
      const space = options.bracketSpacing ? line : softline
      body = node.hash.pairs.length === 0
        ? '{}'
        : group(['{', indent([space, join([',', line], pairs(': '))]), space, '}'])
      break
    }
    case 'paren-hash':
      return group(['(', indent([softline, join(line, pairs('='))]), softline, ')'])
    case 'mustache-hash':
      body = join(line, pairs('='))
      break
    case 'template':
      body = [
        '`',
        ...path.map(
          part => (part.node.type === 'StringLiteral' ? templateText(part.node.value) : ['${', print(), '}']),
          'params',
        ),
        '`',
      ]
      break
  }
  if (node.type === 'MustacheStatement') {
    const open = ['{{', node.strip?.open ? '~' : '']
    const close = [node.strip?.close ? '~' : '', '}}']
    // `{{{` is always a triple-stash: an object as the full mustache needs a space.
    const pad = form === 'object' ? ' ' : ''
    if (form === 'mustache-hash') return group([open, indent([softline, body]), softline, close])
    return group([open, pad, body, pad, close])
  }
  return body
}

function print(path, options, print, args) {
  const { node } = path
  if (node?.[VENEER]) return printVeneer(path, options, print)
  if (node?.type === 'TextNode' && node.chars.includes(MASK)) {
    node.chars = node.chars.replaceAll(MASK, '#')
  }
  const printed = stockPrinter.print(path, options, print, args)
  if (node?.type === 'PathExpression' && typeof printed === 'string') return printed.replaceAll(MASK, '#')
  return printed
}

export const parsers = {
  glimmer: { ...stockParser, preprocess, parse, astFormat: 'veneer-glimmer' },
}

export const printers = {
  'veneer-glimmer': { ...stockPrinter, print },
}
