import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  camelToKebab,
  checkFunctionArgs,
  FunctionCallError,
  functionResultJson,
  isFunctionName,
  kebabToCamel,
  kebabToSnake,
  ManifestError,
  manifestJson,
  MAX_FUNCTION_BODY_BYTES,
  MAX_FUNCTION_DEPTH,
  parseFunctionBody,
  parseFunctionCall,
  parseManifest,
  renameKeys,
  shapeResult,
  snakeToKebab,
  type FunctionSchema,
  type ManifestFunction,
} from '@veneer-ts/ssr'
import { call, callFixture, manifestText } from './functions/reference-host.js'

interface NameFixture {
  valid: { kebab: string; snake: string; camel: string }[]
  invalidKebab: string[]
  invalidSnake: string[]
  invalidCamel: string[]
}
const names = JSON.parse(
  readFileSync(new URL('./fixtures/function-names.json', import.meta.url), 'utf8'),
) as NameFixture

describe('the names of functions and keys', () => {
  for (const { kebab, snake, camel } of names.valid)
    it(`converts ${kebab} in each direction`, () => {
      expect(isFunctionName(kebab)).toBe(true)
      expect(kebabToSnake(kebab)).toBe(snake)
      expect(kebabToCamel(kebab)).toBe(camel)
      expect(snakeToKebab(snake)).toBe(kebab)
      expect(camelToKebab(camel)).toBe(kebab)
    })

  it('refuses a name that is not in kebab case', () => {
    for (const name of names.invalidKebab) {
      expect(isFunctionName(name), name).toBe(false)
      expect(() => kebabToCamel(name), name).toThrow(/kebab/)
    }
  })

  it('refuses a host name that does not convert to kebab case and back', () => {
    for (const name of names.invalidSnake) expect(() => snakeToKebab(name), name).toThrow(/snake/)
    for (const name of names.invalidCamel) expect(() => camelToKebab(name), name).toThrow(/camel/)
  })
})

describe('the manifest', () => {
  it('reads the manifest of the fixture and writes the same bytes', () => {
    const manifest = parseManifest(JSON.parse(manifestText))
    expect(manifest.version).toBe(1)
    expect(manifest.functions.map(f => f.name)).toEqual([
      'bad-result',
      'create-comment',
      'echo',
      'fail',
      'leak',
      'nothing',
    ])
    expect(manifestJson(manifest)).toBe(manifestText)
  })

  it('writes the keys in sorted order and the functions in the order of their names', () => {
    const text = manifestJson({
      version: 1,
      functions: [
        { runtime: 'host', name: 'z', result: { type: 'null' }, args: noArgs },
        { runtime: 'js', name: 'a', result: { type: 'boolean' }, args: noArgs },
      ],
    })
    expect(text.indexOf('"name": "a"')).toBeLessThan(text.indexOf('"name": "z"'))
    expect(text.startsWith('{\n  "functions": [\n    {\n      "args": {')).toBe(true)
    expect(text.endsWith('  "version": 1\n}\n')).toBe(true)
  })

  const noArgs: ManifestFunction['args'] = {
    type: 'object',
    properties: {},
    required: [],
    additionalProperties: false,
  }
  const withArgs = (args: unknown) => ({
    version: 1,
    functions: [{ name: 'f', runtime: 'host', args, result: { type: 'null' } }],
  })
  const withResult = (result: unknown) => ({
    version: 1,
    functions: [{ name: 'f', runtime: 'host', args: noArgs, result }],
  })

  it('refuses a schema outside the subset, and names the path', () => {
    const bad: [unknown, RegExp][] = [
      [{ type: 'string', format: 'email' }, /result: .*format/],
      [{ oneOf: [{ type: 'string' }] }, /result: .*oneOf/],
      [{ type: 'date' }, /result: .*type/],
      [{ type: ['string', 'integer'] }, /result: .*type/],
      [{ type: ['null', 'string'] }, /result: .*type/],
      [{ type: 'string', minLength: -1 }, /result: .*minLength/],
      [{ type: 'string', minLength: 1.5 }, /result: .*minLength/],
      [{ type: 'integer', minLength: 1 }, /result: .*minLength/],
      [{ type: 'number', minimum: '1' }, /result: .*minimum/],
      [{ type: 'array' }, /result: .*items/],
      [{ type: 'array', items: { type: 'x' } }, /result\.items: .*type/],
      [{ enum: [] }, /result: .*enum/],
      [{ enum: [1.5] }, /result: .*enum/],
      [{ enum: [{}] }, /result: .*enum/],
      [{ enum: ['a', 'a'] }, /result: .*enum/],
      [{ type: 'object', properties: {}, required: [] }, /result: .*additionalProperties/],
      [
        { type: 'object', properties: {}, required: [], additionalProperties: true },
        /result: .*additionalProperties/,
      ],
      [
        { type: 'object', properties: {}, required: ['a'], additionalProperties: false },
        /result: .*required/,
      ],
      [
        {
          type: 'object',
          properties: { postId: { type: 'integer' } },
          required: [],
          additionalProperties: false,
        },
        /result: .*postId.*kebab/,
      ],
    ]
    for (const [schema, message] of bad)
      expect(() => parseManifest(withResult(schema)), JSON.stringify(schema)).toThrow(message)
  })

  it('refuses args that are not an object schema', () => {
    expect(() => parseManifest(withArgs({ type: 'string' }))).toThrow(/f\.args: .*object/)
  })

  it('refuses a bad manifest', () => {
    expect(() => parseManifest([])).toThrow(ManifestError)
    expect(() => parseManifest({ version: 2, functions: [] })).toThrow(/version/)
    expect(() => parseManifest({ version: 1, functions: {} })).toThrow(/functions/)
    expect(() => parseManifest({ version: 1, functions: [], extra: 1 })).toThrow(/extra/)
    const one = withResult({ type: 'null' }).functions[0]!
    expect(() =>
      parseManifest({ version: 1, functions: [{ ...one, name: 'createComment' }] }),
    ).toThrow(/name/)
    expect(() => parseManifest({ version: 1, functions: [{ ...one, runtime: 'php' }] })).toThrow(
      /runtime/,
    )
    expect(() => parseManifest({ version: 1, functions: [one, one] })).toThrow(/two functions/)
  })
})

describe('parseFunctionCall', () => {
  it('returns the name, the args and the headers in lower case', () => {
    expect(
      parseFunctionCall({ name: 'create-comment', args: { 'post-id': 1 }, headers: { A: 'b' } }),
    ).toEqual({ name: 'create-comment', args: { 'post-id': 1 }, headers: { a: 'b' } })
    expect(parseFunctionCall({ name: 'nothing', args: {} })).toEqual({
      name: 'nothing',
      args: {},
      headers: {},
    })
  })

  it('refuses a call that does not keep the contract', () => {
    const bad: [unknown, RegExp][] = [
      [null, /object/],
      [[], /object/],
      [{ name: 'createComment', args: {} }, /name/],
      [{ name: '../x', args: {} }, /name/],
      [{ name: 'x' }, /args/],
      [{ name: 'x', args: [] }, /args/],
      [{ name: 'x', args: {}, headers: { a: 1 } }, /headers/],
      [{ name: 'x', args: {}, extra: 1 }, /extra/],
    ]
    for (const [value, message] of bad) {
      expect(() => parseFunctionCall(value), JSON.stringify(value)).toThrow(FunctionCallError)
      expect(() => parseFunctionCall(value), JSON.stringify(value)).toThrow(message)
    }
  })
})

describe('parseFunctionBody', () => {
  it('reads the args of a JSON body', () => {
    expect(parseFunctionBody('{"args":{"a":1}}')).toEqual({ args: { a: 1 } })
  })

  it('refuses a body with more levels of nesting than the limit', () => {
    const nested = (levels: number) =>
      `{"args":{"x":${'['.repeat(levels - 2)}${']'.repeat(levels - 2)}}}`
    expect(MAX_FUNCTION_DEPTH).toBe(callFixture.maxDepth)
    expect(() => parseFunctionBody(nested(MAX_FUNCTION_DEPTH))).not.toThrow()
    expect(() => parseFunctionBody(nested(MAX_FUNCTION_DEPTH + 1))).toThrow(FunctionCallError)
  })

  it('counts the levels of a deep body with no recursion', () => {
    expect(() =>
      parseFunctionBody(`{"args":{"x":${'['.repeat(30000)}${']'.repeat(30000)}}}`),
    ).toThrow(/levels/)
  })
})

describe('checkFunctionArgs and shapeResult', () => {
  const schema: FunctionSchema = {
    type: 'object',
    properties: { n: { type: 'number' }, i: { type: 'integer' } },
    required: ['n'],
    additionalProperties: false,
  }

  it('gives a new object and does not keep an unknown prototype key', () => {
    const args = JSON.parse('{"n":1,"__proto__":{"admin":true}}') as Record<string, unknown>
    const checked = checkFunctionArgs(schema, args)
    // JSON, because the literal `{ __proto__: … }` sets a prototype and has no key.
    expect(JSON.stringify(checked)).toBe('{"ok":false,"fields":{"__proto__":["is not allowed"]}}')
    expect(Object.getPrototypeOf(checked.ok ? {} : checked.fields)).toBe(Object.prototype)
  })

  it('does not read a key of Object.prototype as a key of the value', () => {
    const properties: Record<string, FunctionSchema> = { 'to-string': { type: 'string' } }
    properties['constructor'] = { type: 'string' }
    const optional: FunctionSchema = {
      type: 'object',
      properties,
      required: [],
      additionalProperties: false,
    }
    expect(renameKeys(optional, {}, kebabToCamel)).toEqual({})
    expect(shapeResult(optional, {}, kebabToCamel)).toEqual({})
    expect(shapeResult(optional, { constructor: 'a' }, kebabToCamel)).toEqual({ constructor: 'a' })
  })

  it('reads a getter of a class instance, as an ORM model has', () => {
    class Comment {
      get id(): number {
        return 3
      }
    }
    const result: FunctionSchema = {
      type: 'object',
      properties: { id: { type: 'integer' } },
      required: ['id'],
      additionalProperties: false,
    }
    expect(shapeResult(result, new Comment(), kebabToCamel)).toEqual({ id: 3 })
  })

  it('refuses a value that the result schema does not permit', () => {
    expect(() => shapeResult({ type: 'integer' }, 'three', kebabToCamel)).toThrow()
    expect(() => shapeResult(schema, { i: 1 }, kebabToCamel)).toThrow()
    expect(shapeResult(schema, { n: 1, other: 2 }, kebabToCamel)).toEqual({ n: 1 })
  })
})

describe('functionResultJson', () => {
  it('writes the keys in the order of the contract', () => {
    expect(functionResultJson({ refresh: true, value: 1, ok: true })).toBe(
      '{"ok":true,"value":1,"refresh":true}',
    )
    expect(functionResultJson({ error: { kind: 'invalid' }, ok: false })).toBe(
      '{"ok":false,"error":{"kind":"invalid"}}',
    )
    expect(
      functionResultJson({ ok: false, error: { fields: { a: ['is required'] }, kind: 'invalid' } }),
    ).toBe('{"ok":false,"error":{"kind":"invalid","fields":{"a":["is required"]}}}')
  })
})

describe('the server function cases of the wire contract', () => {
  it('has the body limit of the contract', () => {
    expect(callFixture.maxBodyBytes).toBe(MAX_FUNCTION_BODY_BYTES)
  })

  for (const kind of ['csrf', 'origin'] as const)
    for (const fixtureCase of callFixture.cases.filter(c => c.hosts === 'all' || c.hosts === kind))
      it(`${kind} host: ${fixtureCase.name}`, () => {
        expect(call(fixtureCase.request, kind)).toEqual(fixtureCase.response)
      })

  it('has a refusal case for each security check', () => {
    const statuses = new Set(callFixture.cases.map(c => c.response.status))
    for (const status of [400, 403, 404, 413, 415, 422, 500]) expect(statuses).toContain(status)
    for (const answer of callFixture.cases.filter(c => c.response.status === 500))
      expect(answer.response.body).not.toMatch(/secret|hunter2/)
  })
})
