import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// The CLI test runs the build (`pnpm build` runs before the unit tests in `pnpm gate`).
const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url))

let root = ''
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'veneer-literals-'))
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function write(path: string, text: string): string {
  const file = join(root, path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
  return file
}
const read = (path: string) => readFileSync(join(root, path), 'utf8')

function run(...args: string[]) {
  if (!existsSync(cli)) throw new Error(`${cli} is missing: run pnpm build first`)
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8' })
  return { status: result.status, stdout: result.stdout, stderr: result.stderr }
}

const component = 'export default <template>{{foo [1, 2] { a: 1 }}}</template>;\n'
const rolledBack = 'export default <template>{{foo (array 1 2) (hash a=1)}}</template>;\n'

describe('veneer-literals', () => {
  it('starts with a hashbang, so npm can link it as a bin', () => {
    if (!existsSync(cli)) throw new Error(`${cli} is missing: run pnpm build first`)
    expect(readFileSync(cli, 'utf8').startsWith('#!/usr/bin/env node\n')).toBe(true)
  })

  it('rollback writes (array) and (hash) in place of each literal, in place', () => {
    write('app/components/a.gjs', component)
    write('app/templates/index.hbs', '{{#each [1] as |n|}}{{n}}{{/each}}\n')
    const result = run('rollback', 'app/components/a.gjs', 'app/templates/index.hbs')
    expect(result).toMatchObject({ status: 0, stderr: '' })
    expect(result.stdout).toContain('app/components/a.gjs')
    expect(read('app/components/a.gjs')).toBe(rolledBack)
    expect(read('app/templates/index.hbs')).toBe('{{#each (array 1) as |n|}}{{n}}{{/each}}\n')
  })

  it('rollback walks a folder and skips node_modules and dist', () => {
    write('app/components/a.gjs', component)
    write('app/components/nested/b.gts', component)
    write('app/components/c.js', 'export const c = [1, 2];\n')
    write('app/node_modules/x/d.gjs', component)
    write('app/dist/e.gjs', component)
    const result = run('rollback', 'app')
    expect(result.status).toBe(0)
    expect(read('app/components/a.gjs')).toBe(rolledBack)
    expect(read('app/components/nested/b.gts')).toBe(rolledBack)
    expect(read('app/components/c.js')).toBe('export const c = [1, 2];\n')
    expect(read('app/node_modules/x/d.gjs')).toBe(component)
    expect(read('app/dist/e.gjs')).toBe(component)
  })

  it('rollback --import-helpers adds the imports for an older Ember', () => {
    write('a.gjs', component)
    expect(run('rollback', '--import-helpers', 'a.gjs').status).toBe(0)
    expect(read('a.gjs')).toBe(`import { array, hash } from '@ember/helper';${rolledBack}`)
  })

  it('rollback leaves a file with no literal as it is', () => {
    write('a.gjs', 'export default <template>{{this.x}}</template>;\n')
    const result = run('rollback', '.')
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('0 of 1')
  })

  it('rollback reports a bad literal with its place, and changes the other files', () => {
    write('bad.hbs', '<p>\n  {{foo [1,, 2]}}\n</p>\n')
    write('good.hbs', '{{foo [1]}}\n')
    const result = run('rollback', 'bad.hbs', 'good.hbs')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('bad.hbs:2:12: Two commas')
    expect(read('bad.hbs')).toBe('<p>\n  {{foo [1,, 2]}}\n</p>\n')
    expect(read('good.hbs')).toBe('{{foo (array 1)}}\n')
  })

  it('check lists each file that has a literal and exits 1', () => {
    write('app/a.gjs', component)
    write('app/b.hbs', '<p>\n  {{foo { a: 1 }}}\n</p>\n')
    write('app/c.hbs', '{{foo (array 1)}}\n')
    const result = run('check', 'app')
    expect(result.status).toBe(1)
    expect(result.stdout.trim().split('\n')).toEqual([
      'app/a.gjs:1:32: 2 literals',
      'app/b.hbs:2:9: 1 literal',
    ])
    // check does not change a file.
    expect(read('app/a.gjs')).toBe(component)
  })

  it('check exits 0 when no file has a literal', () => {
    write('app/c.hbs', '{{foo (array 1)}}\n')
    const result = run('check', 'app')
    expect(result).toMatchObject({ status: 0, stderr: '' })
  })

  it('check exits 0 after a rollback', () => {
    write('app/a.gjs', component)
    run('rollback', 'app')
    expect(run('check', 'app').status).toBe(0)
  })

  it('rollback writes concat in place of each template string, with the import', () => {
    write('app/a.gjs', 'export default <template>{{`Hi ${@name}`}}</template>;\n')
    write('app/b.hbs', '<p>{{`${@count} items`}} {{foo `x`}}</p>\n')
    const result = run('rollback', 'app')
    expect(result).toMatchObject({ status: 0, stderr: '' })
    expect(read('app/a.gjs')).toBe(
      "import { concat } from '@ember/helper';" +
        'export default <template>{{concat "Hi " @name}}</template>;\n',
    )
    expect(read('app/b.hbs')).toBe('<p>{{concat @count " items"}} {{foo "x"}}</p>\n')
    expect(run('check', 'app').status).toBe(0)
  })

  it('check lists a file that has only a template string', () => {
    write('a.hbs', '<p>\n  {{foo `x`}}\n</p>\n')
    write('b.gjs', 'export default <template>{{`${@a}`}} {{foo [1]}}</template>;\n')
    const result = run('check', '.')
    expect(result.status).toBe(1)
    expect(result.stdout.trim().split('\n')).toEqual([
      'a.hbs:2:9: 1 literal',
      'b.gjs:1:28: 2 literals',
    ])
  })

  it('rollback writes (hash) for a hash literal and an accessor for a private name', () => {
    write(
      'app/counter.gjs',
      [
        'export default class Counter {',
        '  #count = 1;',
        '  <template>{{foo (a=this.#count)}}</template>',
        '}',
        '',
      ].join('\n'),
    )
    const result = run('rollback', 'app')
    expect(result).toMatchObject({ status: 0, stderr: '' })
    expect(read('app/counter.gjs')).toBe(
      [
        'let __veneer_private_count;export default class Counter {',
        '  #count = 1;',
        '  static { __veneer_private_count = (o) => o.#count; } <template>{{foo (hash a=(__veneer_private_count this))}}</template>',
        '}',
        '',
      ].join('\n'),
    )
    expect(run('check', 'app').status).toBe(0)
  })

  it('check lists a file that has only a private name', () => {
    write('a.gjs', 'export default class A {\n  #b = 1;\n  <template>{{this.#b}}</template>\n}\n')
    const result = run('check', '.')
    expect(result.status).toBe(1)
    expect(result.stdout.trim()).toBe('a.gjs:3:15: 1 literal')
  })

  it('rollback reports a private name that is not in a class with its place', () => {
    write('bad.hbs', '<p>\n  {{this.#count}}</p>\n')
    const result = run('rollback', 'bad.hbs')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(
      'bad.hbs:2:10: A private name is only in the <template> of a class body.',
    )
  })

  it('rollback reports a bad template string with its place', () => {
    write('bad.hbs', '<p>\n  {{`a ${}`}}\n</p>\n')
    const result = run('rollback', 'bad.hbs')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('bad.hbs:2:8: This "${}" has no value')
  })

  it('shows the usage and exits 2 for a bad command line', () => {
    expect(run('--help')).toMatchObject({ status: 0 })
    expect(run('--help').stdout).toContain('usage: veneer-literals')
    expect(run('--help').stdout).toContain('an accessor function for each private name')
    expect(run()).toMatchObject({ status: 2 })
    expect(run('rollback')).toMatchObject({ status: 2 })
    expect(run('move', 'a.gjs')).toMatchObject({ status: 2 })
    expect(run('check', '--no-such-flag', 'a.gjs')).toMatchObject({ status: 2 })
  })

  it('exits 2 for a path that does not exist', () => {
    const result = run('check', 'missing.gjs')
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('missing.gjs')
  })
})
