import { describe, expect, it } from 'vitest'
import {
  isWrittenTest,
  MARKER,
  packageJsonTest,
  parseWrittenTest,
  templateTest,
  testPath,
  viteTest,
} from '../src/written-tests'

describe('testPath', () => {
  it('puts the test of a file in tests/veneer, at the path of the file', () => {
    expect(testPath('app/components/card.gjs')).toBe(
      'tests/veneer/app/components/card.gjs.test.mjs',
    )
    expect(testPath('package.json')).toBe('tests/veneer/package.json.test.mjs')
  })
})

describe('templateTest', () => {
  const original = 'a `b` ${c} \\d \\` \r\n<template>{{foo (hash a=1)}}</template>\n'

  it('starts with the marker', () => {
    const text = templateTest({ file: 'app/a.gjs', original, changes: [] })
    expect(text.startsWith(`${MARKER} veneer eject removes this file.\n`)).toBe(true)
    expect(isWrittenTest(text)).toBe(true)
    expect(isWrittenTest('// A test of the app.\n')).toBe(false)
  })

  it('imports only node built-ins and @veneer-ts/compiler', () => {
    const text = templateTest({ file: 'app/a.gjs', original, changes: [] })
    const imports = [...text.matchAll(/^import .* from '([^']+)'$/gm)].map(match => match[1])
    expect(imports).toEqual([
      'node:assert/strict',
      'node:fs',
      'node:path',
      'node:test',
      '@veneer-ts/compiler',
    ])
  })

  it('finds the root of the app from the folder of the test', () => {
    expect(templateTest({ file: 'app/components/a.gjs', original, changes: [] })).toContain(
      "const root = join(import.meta.dirname, '../../../..')",
    )
    expect(templateTest({ file: 'a.hbs', original, changes: [] })).toContain(
      "const root = join(import.meta.dirname, '../..')",
    )
  })

  it('keeps the original text and the changes, so that veneer eject can read them back', () => {
    const changes = [
      { offset: 0, remove: 'a ', insert: '' },
      { offset: original.indexOf('hash'), remove: '', insert: ' ' },
      { offset: original.indexOf('\\d'), remove: '\\d \'x" ', insert: '' },
    ]
    const text = templateTest({ file: 'app/a.gjs', original, changes })
    expect(parseWrittenTest(text)).toEqual({ file: 'app/a.gjs', original, changes })
  })

  it('reads back a test that prettier formatted with single quotes', () => {
    const changes = [{ offset: 0, remove: 'a "', insert: '' }]
    const text = templateTest({ file: 'app/a.gjs', original: 'a "b', changes }).replace(
      `remove: "a \\"", insert: ""`,
      `remove: 'a "', insert: ''`,
    )
    expect(text).toContain(`remove: 'a "'`)
    expect(parseWrittenTest(text)).toEqual({ file: 'app/a.gjs', original: 'a "b', changes })
  })
})

describe('packageJsonTest', () => {
  it('checks the Veneer packages and keeps the ember-source range from before', () => {
    const text = packageJsonTest({
      devDependencies: ['@veneer-ts/compiler', '@veneer-ts/ember'],
      emberSource: { field: 'devDependencies', before: '~7.4.0' },
      script: true,
    })
    expect(isWrittenTest(text)).toBe(true)
    expect(text).toContain("for (const name of ['@veneer-ts/compiler', '@veneer-ts/ember'])")
    expect(text).toContain("pkg.devDependencies?.['ember-source']")
    expect(parseWrittenTest(text)).toEqual({ file: 'package.json', emberSourceBefore: '~7.4.0' })
  })

  it('has no check of ember-source when the alias is not there', () => {
    const text = packageJsonTest({ devDependencies: ['@veneer-ts/ember'], script: false })
    expect(text).not.toContain('ember-source')
    expect(text).not.toContain('test:veneer')
    expect(parseWrittenTest(text)).toEqual({ file: 'package.json' })
  })
})

describe('viteTest', () => {
  it('reads the config and imports the plugin', () => {
    const text = viteTest({ file: 'vite.config.mjs' })
    expect(isWrittenTest(text)).toBe(true)
    expect(text).toContain("import { veneerLiterals } from '@veneer-ts/compiler/vite'")
    expect(text).toContain(
      "readFileSync(join(import.meta.dirname, '../..', 'vite.config.mjs'), 'utf8')",
    )
    expect(parseWrittenTest(text)).toEqual({ file: 'vite.config.mjs' })
  })
})

describe('parseWrittenTest', () => {
  it('gives null for a file with no marker', () => {
    expect(parseWrittenTest("const file = 'a'\n")).toBe(null)
  })
})
