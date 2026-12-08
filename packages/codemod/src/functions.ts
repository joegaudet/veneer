// `veneer functions <manifest> --out <file> [--check]`: the typed module of the server functions
// of a host. It reads the manifest that the host command wrote, and writes one export for each
// function: `serverFunction` of `@veneer-ts/ember` with the types of the args and of the value
// (keys in camel case) and the key schemas that the client uses to rename the keys.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import {
  kebabToCamel,
  parseManifest,
  type FunctionManifest,
  type FunctionObjectSchema,
  type FunctionSchema,
} from '@veneer-ts/ssr'

// A name in camel case cannot start with "$", so no export of a function has this name.
const RUNTIME = '$serverFunction'

const RESERVED = new Set(
  (
    'arguments await break case catch class const continue debugger default delete do else enum ' +
    'eval export extends false finally for function if implements import in instanceof interface ' +
    'let new null package private protected public return static super switch this throw true ' +
    'try typeof var void while with yield'
  ).split(' '),
)

const quote = (text: string | number): string => JSON.stringify(text)
const pascal = (camel: string): string => camel[0]!.toUpperCase() + camel.slice(1)
/** A key of an object literal: bare when it is a name, else in quotes. */
const key = (name: string): string => (/^[a-z][a-z0-9]*$/i.test(name) ? name : quote(name))

/** The type name of a schema and whether it can be null. `undefined` for an enum. */
function typeOf(schema: FunctionSchema): { name: string; nullable: boolean } | undefined {
  if ('enum' in schema) return undefined
  const type = schema.type
  return Array.isArray(type) ? { name: type[0], nullable: true } : { name: type, nullable: false }
}

/** The members of an object type, one for each property, in the order of the kebab names. */
function members(schema: FunctionObjectSchema): string[] {
  return Object.keys(schema.properties)
    .sort()
    .map(name => {
      const optional = schema.required.includes(name) ? '' : '?'
      return `${kebabToCamel(name)}${optional}: ${tsType(schema.properties[name]!)}`
    })
}

/** The TS type of a schema. */
function tsType(schema: FunctionSchema): string {
  const type = typeOf(schema)
  if (type === undefined)
    return (schema as { enum: (string | number)[] }).enum.map(item => quote(item)).join(' | ')
  let text: string
  if ('items' in schema) {
    const items = tsType(schema.items)
    text = items.includes(' | ') ? `(${items})[]` : `${items}[]`
  } else if ('properties' in schema) {
    const list = members(schema)
    text = list.length === 0 ? 'Record<string, never>' : `{ ${list.join('; ')} }`
  } else text = type.name === 'integer' ? 'number' : type.name
  return type.nullable && type.name !== 'null' ? `${text} | null` : text
}

/** The key schema of a schema: only the keys of each object and the items of each array. */
function keySchema(schema: FunctionSchema): string {
  if ('properties' in schema) {
    const list = Object.keys(schema.properties)
      .sort()
      .map(name => `${key(name)}: ${keySchema(schema.properties[name]!)}`)
    return list.length === 0 ? '{ properties: {} }' : `{ properties: { ${list.join(', ')} } }`
  }
  if ('items' in schema) {
    const items = keySchema(schema.items)
    return items === '{}' ? '{}' : `{ items: ${items} }`
  }
  return '{}'
}

/** The declaration of a named type: an interface for an object with keys, else a type alias. */
function declaration(name: string, schema: FunctionSchema): string {
  const type = typeOf(schema)
  if (type && !type.nullable && 'properties' in schema && members(schema).length > 0)
    return `export interface ${name} {\n${members(schema)
      .map(member => `  ${member}\n`)
      .join('')}}\n`
  return `export type ${name} = ${tsType(schema)}\n`
}

/**
 * The text of the typed module. `source` is the path of the manifest from the folder of the
 * module: the header names it. The text is the same for the same functions: the functions in
 * the order of their names, and the keys in sorted order.
 */
export function functionsModule(manifest: FunctionManifest, source: string): string {
  const functions = [...manifest.functions].sort((a, b) => (a.name < b.name ? -1 : 1))
  const blocks = functions.map(entry => {
    const name = kebabToCamel(entry.name)
    if (RESERVED.has(name))
      throw new Error(
        `the function ${quote(entry.name)} gives the export ${name}, a reserved word: give the function a different name`,
      )
    const args = `${pascal(name)}Args`
    const result = `${pascal(name)}Result`
    return (
      declaration(args, entry.args) +
      declaration(result, entry.result) +
      `export const ${name} = ${RUNTIME}<${args}, ${result}>(\n` +
      `  ${quote(entry.name)},\n` +
      `  ${keySchema(entry.args)},\n` +
      `  ${keySchema(entry.result)},\n` +
      ')\n'
    )
  })
  return (
    `// Generated by \`veneer functions\` from ${source}.\n` +
    '// Do not edit it. Write the manifest again on the host, then run `veneer functions` again.\n' +
    `import { serverFunction as ${RUNTIME} } from '@veneer-ts/ember'\n\n` +
    blocks.join('\n')
  )
}

/** What `writeFunctionsModule` did. */
export interface FunctionsOutcome {
  /** The export names, in order. */
  names: string[]
  /** `written`; with `check`, `current`, `missing` or `different`. */
  state: 'written' | 'current' | 'missing' | 'different'
}

/**
 * Reads the manifest at `manifestPath` and writes the typed module to `out`. With `check`, it
 * writes nothing, and tells whether the file at `out` has the same text. It throws a
 * `ManifestError` (or a `SyntaxError` for a file that is not JSON) and writes no file then.
 */
export function writeFunctionsModule(
  manifestPath: string,
  out: string,
  check = false,
): FunctionsOutcome {
  const manifest = parseManifest(JSON.parse(readFileSync(resolve(manifestPath), 'utf8')))
  const target = resolve(out)
  const source = relative(dirname(target), resolve(manifestPath)).split(sep).join('/')
  const text = functionsModule(manifest, source)
  const names = manifest.functions.map(entry => kebabToCamel(entry.name)).sort()
  if (check) {
    if (!existsSync(target)) return { names, state: 'missing' }
    return { names, state: readFileSync(target, 'utf8') === text ? 'current' : 'different' }
  }
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, text)
  return { names, state: 'written' }
}
