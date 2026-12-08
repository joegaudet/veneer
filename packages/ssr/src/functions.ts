// The server function parts of the wire contract: the names, the manifest, the trust boundary
// of a call, the schema check and the bytes of the answer. This module imports no Node
// built-in, so `@veneer-ts/ssr/fetch` can export it. The Ruby, Python and PHP adapters do the
// same steps, and the fixtures `tests/fixtures/function-*.json` are the reference for each.
import type {
  FunctionCall,
  FunctionManifest,
  FunctionObjectSchema,
  FunctionResult,
  FunctionSchema,
  ManifestFunction,
} from './contract.js'
import { isPlainObject } from './island.js'

/** The path prefix of the server function endpoint of a host. Each adapter can change it. */
export const FUNCTION_PREFIX = '/_veneer/fn/'
/** The largest body of a call, in bytes. A larger body gets 413. */
export const MAX_FUNCTION_BODY_BYTES = 65_536
/** The most levels of nesting in the body of a call. The body object is level 1. */
export const MAX_FUNCTION_DEPTH = 32

const KEBAB = /^[a-z][a-z0-9]*(?:-[a-z][a-z0-9]*)*$/
const SNAKE = /^[a-z][a-z0-9]*(?:_[a-z][a-z0-9]*)*$/
const CAMEL = /^[a-z][a-z0-9]*(?:[A-Z][a-z0-9]*)*$/

/** True for a name in kebab case: the form of a function name and a key on the wire. */
export const isFunctionName = (name: unknown): name is string =>
  typeof name === 'string' && KEBAB.test(name)

function mustMatch(name: string, pattern: RegExp, form: string): void {
  if (!pattern.test(name)) throw new Error(`${JSON.stringify(name)} is not a name in ${form} case`)
}

/** `post-id` to `postId`. */
export function kebabToCamel(name: string): string {
  mustMatch(name, KEBAB, 'kebab')
  return name.replace(/-([a-z])/g, (_, char: string) => char.toUpperCase())
}

/** `postId` to `post-id`. */
export function camelToKebab(name: string): string {
  mustMatch(name, CAMEL, 'camel')
  return name.replace(/[A-Z]/g, char => `-${char.toLowerCase()}`)
}

/** `post-id` to `post_id`. */
export function kebabToSnake(name: string): string {
  mustMatch(name, KEBAB, 'kebab')
  return name.replaceAll('-', '_')
}

/** `post_id` to `post-id`. */
export function snakeToKebab(name: string): string {
  mustMatch(name, SNAKE, 'snake')
  return name.replaceAll('_', '-')
}

/** A call or a body that does not keep the contract. The adapter answers 400. */
export class FunctionCallError extends Error {
  override name = 'FunctionCallError'
}

/** A manifest that does not keep the format. The message names the path. */
export class ManifestError extends Error {
  override name = 'ManifestError'
}

/** A value of a function that does not match its result schema. The adapter answers 500. */
export class FunctionResultError extends Error {
  override name = 'FunctionResultError'
}

/**
 * Reads a function call. This is the trust boundary: a host or the sidecar reads only the call
 * that this function returns. It throws a `FunctionCallError` when the value does not keep the
 * contract. It does not check the args against the schema: `checkFunctionArgs` does.
 */
export function parseFunctionCall(value: unknown): FunctionCall {
  if (!isPlainObject(value)) throw new FunctionCallError('a function call must be an object')
  for (const key of Object.keys(value))
    if (!['name', 'args', 'headers'].includes(key))
      throw new FunctionCallError(`a function call has no key "${key}"`)
  const { name, args, headers = {} } = value
  if (!isFunctionName(name))
    throw new FunctionCallError('name must be in kebab case, for example "create-comment"')
  if (!isPlainObject(args)) throw new FunctionCallError('args must be an object')
  if (!isPlainObject(headers)) throw new FunctionCallError('headers must be an object')
  const lower: Record<string, string> = {}
  for (const [header, text] of Object.entries(headers)) {
    if (typeof text !== 'string')
      throw new FunctionCallError(`headers: the value of "${header}" must be a string`)
    lower[header.toLowerCase()] = text
  }
  return { name, args, headers: lower }
}

/** The count of levels of a JSON value. It uses a stack, not recursion. */
function depthOver(value: unknown, limit: number): boolean {
  const stack: [unknown, number][] = [[value, 1]]
  while (stack.length > 0) {
    const [item, level] = stack.pop()!
    if (typeof item !== 'object' || item === null) continue
    if (level > limit) return true
    for (const child of Object.values(item)) stack.push([child, level + 1])
  }
  return false
}

/**
 * Reads the text of a call body: JSON, `MAX_FUNCTION_DEPTH` levels or fewer, an object with
 * only the key `args`, and `args` an object. It throws a `FunctionCallError` (400) otherwise.
 * The adapter checks the size (413) before it reads the body.
 */
export function parseFunctionBody(text: string): { args: Record<string, unknown> } {
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    throw new FunctionCallError('the body is not JSON')
  }
  if (depthOver(body, MAX_FUNCTION_DEPTH))
    throw new FunctionCallError(`the body has more than ${MAX_FUNCTION_DEPTH} levels`)
  if (!isPlainObject(body) || Object.keys(body).join() !== 'args' || !isPlainObject(body['args']))
    throw new FunctionCallError('the body must be {"args": {…}}')
  return { args: body['args'] }
}

/** A call that a host sends to `POST /function` of the sidecar. */
export interface ForwardedCall {
  name: string
  args: Record<string, unknown>
  context: Record<string, unknown>
}

/**
 * Reads the JSON body of `POST /function` of the sidecar: an object with only the keys `name`
 * (a string), `args` (an object) and `context` (an object). The args have the depth limit of a
 * call body. It throws a `FunctionCallError` (400) otherwise. It does not check the name: the
 * sidecar answers 404 for a name that it does not have.
 */
export function parseForwardedCall(body: unknown): ForwardedCall {
  if (
    !isPlainObject(body) ||
    Object.keys(body).sort().join() !== 'args,context,name' ||
    typeof body['name'] !== 'string' ||
    !isPlainObject(body['args']) ||
    !isPlainObject(body['context'])
  )
    throw new FunctionCallError(
      'the body must be an object with the keys name (a string), args (an object) and context (an object)',
    )
  // `{"args": …}` of the call body is one level, so the args can have one level less.
  if (depthOver(body['args'], MAX_FUNCTION_DEPTH - 1))
    throw new FunctionCallError(`the args have more than ${MAX_FUNCTION_DEPTH - 1} levels`)
  return { name: body['name'], args: body['args'], context: body['context'] }
}

// ---------- the schema subset ----------

type TypeName = 'string' | 'integer' | 'number' | 'boolean' | 'null' | 'array' | 'object'
const TYPE_NAMES: TypeName[] = ['string', 'integer', 'number', 'boolean', 'null', 'array', 'object']
const KEYS: Record<TypeName, string[]> = {
  string: ['minLength', 'maxLength'],
  integer: ['minimum', 'maximum'],
  number: ['minimum', 'maximum'],
  boolean: [],
  null: [],
  array: ['items', 'minItems', 'maxItems'],
  object: ['properties', 'required', 'additionalProperties'],
}
const COUNTS = ['minLength', 'maxLength', 'minItems', 'maxItems']

/** The type name of a schema and whether it can be null. `undefined` for an enum. */
function typeOf(schema: FunctionSchema): { name: TypeName; nullable: boolean } | undefined {
  if ('enum' in schema) return undefined
  const type = schema.type
  return Array.isArray(type) ? { name: type[0], nullable: true } : { name: type, nullable: false }
}

const isCount = (value: unknown): boolean => Number.isSafeInteger(value) && (value as number) >= 0

/** Checks that `value` is a schema of the subset. It throws a `ManifestError` with the path. */
function readSchema(value: unknown, path: string): FunctionSchema {
  const fail = (message: string): never => {
    throw new ManifestError(`${path}: ${message}`)
  }
  if (!isPlainObject(value)) return fail('a schema must be an object')
  if ('enum' in value) {
    for (const key of Object.keys(value)) if (key !== 'enum') fail(`an enum has no key "${key}"`)
    const values = value['enum']
    if (!Array.isArray(values) || values.length === 0) return fail('enum must be a list of values')
    for (const item of values)
      if (typeof item !== 'string' && !Number.isSafeInteger(item))
        fail('each enum value must be a string or an integer')
    if (new Set(values).size !== values.length) fail('enum has a value two times')
    return { enum: values as (string | number)[] }
  }
  if (!('type' in value)) {
    const key = Object.keys(value)[0]
    return fail(
      key === undefined ? 'a schema must have a type or an enum' : `a schema has no key "${key}"`,
    )
  }
  const type = value['type']
  const pair = Array.isArray(type) && type.length === 2 && type[1] === 'null' && type[0] !== 'null'
  const name = pair ? type[0] : type
  if (!TYPE_NAMES.includes(name as TypeName))
    return fail(`type must be one of ${TYPE_NAMES.join(', ')}, or [<type>, "null"]`)
  if (Array.isArray(type) && !pair) fail('type can be a list only as [<type>, "null"]')
  const typeName = name as TypeName
  for (const key of Object.keys(value))
    if (key !== 'type' && !KEYS[typeName].includes(key))
      fail(`a schema of type ${typeName} has no key "${key}"`)
  for (const key of COUNTS)
    if (key in value && !isCount(value[key])) fail(`${key} must be an integer of 0 or more`)
  for (const key of ['minimum', 'maximum'])
    if (key in value && !(typeof value[key] === 'number' && Number.isFinite(value[key])))
      fail(`${key} must be a number`)
  for (const [low, high] of [
    ['minLength', 'maxLength'],
    ['minimum', 'maximum'],
    ['minItems', 'maxItems'],
  ] as const)
    if (low in value && high in value && (value[low] as number) > (value[high] as number))
      fail(`${low} must not be more than ${high}`)
  if (typeName === 'array') {
    if (!('items' in value)) fail('an array schema must have items')
    return { ...value, items: readSchema(value['items'], `${path}.items`) } as FunctionSchema
  }
  if (typeName === 'object') {
    if (value['additionalProperties'] !== false) fail('additionalProperties must be false')
    const properties = value['properties']
    if (!isPlainObject(properties)) return fail('properties must be an object')
    const required = value['required']
    if (!Array.isArray(required)) return fail('required must be a list')
    const read: Record<string, FunctionSchema> = {}
    for (const [key, child] of Object.entries(properties)) {
      if (!isFunctionName(key)) fail(`property "${key}" must be in kebab case`)
      read[key] = readSchema(child, `${path}.properties.${key}`)
    }
    for (const key of required)
      if (typeof key !== 'string' || !(key in read)) fail(`required has "${key}", not a property`)
    if (new Set(required).size !== required.length) fail('required has a key two times')
    return { ...value, properties: read, required } as FunctionSchema
  }
  return { ...value } as FunctionSchema
}

/**
 * Reads a manifest and checks that each schema is in the subset. It throws a `ManifestError`
 * that names the path, for example `create-comment.args.properties.body: …`.
 */
export function parseManifest(value: unknown): FunctionManifest {
  if (!isPlainObject(value)) throw new ManifestError('a manifest must be an object')
  for (const key of Object.keys(value))
    if (key !== 'version' && key !== 'functions')
      throw new ManifestError(`a manifest has no key "${key}"`)
  if (value['version'] !== 1) throw new ManifestError('version must be 1')
  const list = value['functions']
  if (!Array.isArray(list)) throw new ManifestError('functions must be a list')
  const seen = new Set<string>()
  const functions = list.map((entry: unknown, index): ManifestFunction => {
    if (!isPlainObject(entry)) throw new ManifestError(`functions.${index} must be an object`)
    const { name, runtime } = entry
    if (!isFunctionName(name))
      throw new ManifestError(`functions.${index}: name must be in kebab case`)
    for (const key of Object.keys(entry))
      if (!['name', 'runtime', 'args', 'result'].includes(key))
        throw new ManifestError(`${name}: a function has no key "${key}"`)
    if (seen.has(name)) throw new ManifestError(`two functions have the name ${name}`)
    seen.add(name)
    if (runtime !== 'host' && runtime !== 'js')
      throw new ManifestError(`${name}: runtime must be "host" or "js"`)
    const args = readSchema(entry['args'], `${name}.args`)
    if (!('type' in args) || args.type !== 'object')
      throw new ManifestError(`${name}.args: args must be an object schema that cannot be null`)
    const result = readSchema(entry['result'], `${name}.result`)
    return { name, runtime, args: args as ManifestFunction['args'], result }
  })
  return { version: 1, functions }
}

/** A copy of a schema with the keys of each object in sorted order, and `required` sorted. */
function canonical(value: unknown, key = ''): unknown {
  if (Array.isArray(value))
    return key === 'required' ? [...(value as string[])].sort() : value.map(item => canonical(item))
  if (!isPlainObject(value)) return value
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map(name => [name, canonical(value[name], name)]),
  )
}

/**
 * The bytes of a manifest file: the keys of each object in sorted order, `required` sorted, the
 * functions in the order of their names, two spaces for each level and a newline at the end.
 * Each host command writes the same bytes for the same functions.
 */
export function manifestJson(manifest: FunctionManifest): string {
  const functions = [...manifest.functions].sort((a, b) => (a.name < b.name ? -1 : 1))
  return `${JSON.stringify(canonical({ ...manifest, functions }), null, 2)}\n`
}

// ---------- the schema check ----------

const NOUNS: Record<TypeName, string> = {
  string: 'a string',
  integer: 'an integer',
  number: 'a number',
  boolean: 'true or false',
  null: 'null',
  array: 'a list',
  object: 'an object',
}
const count = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`

function hasType(name: TypeName, value: unknown): boolean {
  switch (name) {
    case 'string':
      return typeof value === 'string'
    case 'integer':
      return Number.isSafeInteger(value)
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
    case 'boolean':
      return typeof value === 'boolean'
    case 'null':
      return value === null
    case 'array':
      return Array.isArray(value)
    case 'object':
      return isPlainObject(value)
  }
}

/** The number of a limit key of a schema (`minLength`, `maximum`), or undefined. */
function limit(schema: FunctionSchema, key: string): number | undefined {
  const value: unknown = Reflect.get(schema, key)
  return typeof value === 'number' ? value : undefined
}

/** The first message for a value, or undefined. It does not look into the children. */
function ownError(schema: FunctionSchema, value: unknown): string | undefined {
  const type = typeOf(schema)
  if (type === undefined) {
    const values = (schema as { enum: (string | number)[] }).enum
    return values.includes(value as string | number)
      ? undefined
      : `must be one of ${values.map(item => JSON.stringify(item)).join(', ')}`
  }
  if (type.nullable && value === null) return undefined
  if (!hasType(type.name, value))
    return `must be ${NOUNS[type.name]}${type.nullable ? ' or null' : ''}`
  const size =
    type.name === 'string'
      ? [...(value as string)].length
      : type.name === 'array'
        ? (value as unknown[]).length
        : undefined
  const noun = type.name === 'string' ? 'character' : 'item'
  const [low, high] = type.name === 'string' ? ['minLength', 'maxLength'] : ['minItems', 'maxItems']
  if (size !== undefined) {
    const min = limit(schema, low!)
    const max = limit(schema, high!)
    if (min !== undefined && size < min) return `must have ${count(min, noun)} or more`
    if (max !== undefined && size > max) return `must have ${count(max, noun)} or fewer`
  }
  if (type.name === 'integer' || type.name === 'number') {
    const minimum = limit(schema, 'minimum')
    const maximum = limit(schema, 'maximum')
    if (minimum !== undefined && (value as number) < minimum)
      return `must be ${JSON.stringify(minimum)} or more`
    if (maximum !== undefined && (value as number) > maximum)
      return `must be ${JSON.stringify(maximum)} or less`
  }
  return undefined
}

const join = (path: string, key: string | number): string => (path ? `${path}.${key}` : `${key}`)

/**
 * Checks `value` against `schema`, adds a message for each bad field to `fields`, and returns a
 * new value. The order of the fields: the properties of an object in sorted order (depth
 * first), then the keys that the schema does not declare, in the order of the value. A value
 * that fails its own check gets one message, and its children are not checked.
 */
function check(
  schema: FunctionSchema,
  value: unknown,
  path: string,
  fields: Map<string, string[]>,
): unknown {
  const message = ownError(schema, value)
  if (message !== undefined) {
    fields.set(path, [message])
    return undefined
  }
  if (value === null || !('type' in schema)) return value
  if (Array.isArray(value) && 'items' in schema)
    return value.map((item, index) => check(schema.items, item, join(path, index), fields))
  if ('properties' in schema) {
    const object = value as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(schema.properties).sort()) {
      if (Object.hasOwn(object, key))
        out[key] = check(schema.properties[key]!, object[key], join(path, key), fields)
      else if (schema.required.includes(key)) fields.set(join(path, key), ['is required'])
    }
    for (const key of Object.keys(object))
      if (!Object.hasOwn(schema.properties, key)) fields.set(join(path, key), ['is not allowed'])
    return out
  }
  return value
}

/**
 * Checks the args of a call against the args schema of the function. It returns a new object
 * with only the declared keys, or the messages for each bad field (the adapter answers 422).
 */
export function checkFunctionArgs(
  schema: FunctionObjectSchema,
  args: Record<string, unknown>,
): { ok: true; value: Record<string, unknown> } | { ok: false; fields: Record<string, string[]> } {
  // A Map, then `Object.fromEntries`: a key such as `__proto__` becomes a key of the object, and
  // does not set its prototype.
  const fields = new Map<string, string[]>()
  const value = check(schema, args, '', fields)
  return fields.size > 0
    ? { ok: false, fields: Object.fromEntries(fields) }
    : { ok: true, value: value as Record<string, unknown> }
}

/**
 * True when `object` has the key `key`: an own key, or a getter of a class (an ORM model). A key
 * of `Object.prototype`, such as `constructor`, is not a key of the value.
 */
function hasKey(object: object, key: string): boolean {
  if (Object.hasOwn(object, key)) return true
  return key in object && !(key in Object.prototype)
}

/**
 * Copies a value and gives each declared key of each object a new name. `read` gives the name
 * of a key in `value`, and `write` the name in the copy. A key that the schema does not declare
 * is not copied. A value that does not have the form of the schema is copied as it is.
 */
function walk(
  schema: FunctionSchema,
  value: unknown,
  read: (key: string) => string,
  write: (key: string) => string,
): unknown {
  if (Array.isArray(value))
    return 'items' in schema ? value.map(item => walk(schema.items, item, read, write)) : value
  if (typeof value !== 'object' || value === null || !('properties' in schema)) return value
  const object = value as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(schema.properties)) {
    const from = read(key)
    if (hasKey(object, from) && object[from] !== undefined)
      out[write(key)] = walk(schema.properties[key]!, object[from], read, write)
  }
  return out
}

/** The checked args with the key names of the host, for example `postId` or `post_id`. */
export function renameKeys(
  schema: FunctionSchema,
  value: unknown,
  hostName: (kebab: string) => string,
): unknown {
  return walk(schema, value, key => key, hostName)
}

/**
 * The value that a function returned, as the wire sends it: the keys in kebab case, only the
 * keys that the result schema declares, in the order of the schema. It throws a
 * `FunctionResultError` when the value does not match the schema (the adapter answers 500).
 */
export function shapeResult(
  schema: FunctionSchema,
  value: unknown,
  hostName: (kebab: string) => string,
): unknown {
  const fields = new Map<string, string[]>()
  const shaped = check(
    schema,
    walk(schema, value ?? null, hostName, key => key),
    '',
    fields,
  )
  if (fields.size > 0)
    throw new FunctionResultError(
      `the value does not match the result schema: ${[...fields.keys()].join(', ')}`,
    )
  return shaped
}

/** The bytes of an answer, with the keys in the order of the contract. */
export function functionResultJson(result: FunctionResult): string {
  if (result.ok)
    return JSON.stringify({ ok: true, value: result.value ?? null, refresh: result.refresh })
  const { kind, fields } = result.error
  return JSON.stringify({ ok: false, error: fields ? { kind, fields } : { kind } })
}
