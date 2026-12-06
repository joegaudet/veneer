// The type files of each package must load in an app that uses `"moduleResolution": "nodenext"`
// (or `node16`), as many Node servers do. In such an app, a relative import with no file
// extension (`from './host'`) does not resolve, and each type that comes through it is `any`.
// This test reads each `.d.ts` file that a package publishes (`dist/`, after `pnpm build`) and
// resolves each relative import with the `nodenext` rules of TypeScript.
// The rules: https://www.typescriptlang.org/docs/handbook/modules/reference.html#node16-node18-nodenext
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = fileURLToPath(new URL('..', import.meta.url))
const packagesDir = join(root, 'packages')

const options = {
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
}

function typeFiles(dir) {
  const files = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) files.push(...typeFiles(path))
    else if (name.endsWith('.d.ts')) files.push(path)
  }
  return files
}

function specifiers(file) {
  const info = ts.preProcessFile(readFileSync(file, 'utf8'), true, true)
  return info.importedFiles.map(ref => ref.fileName)
}

const packages = readdirSync(packagesDir)
  .map(name => join(packagesDir, name))
  .filter(dir => existsSync(join(dir, 'package.json')))

test('each package publishes type files', () => {
  for (const dir of packages) {
    const name = relative(root, dir)
    assert.ok(existsSync(join(dir, 'dist')), `${name}/dist is missing: run pnpm build first`)
    assert.ok(typeFiles(join(dir, 'dist')).length > 0, `${name}/dist has no .d.ts file`)
  }
})

test('each relative import in a published type file resolves with nodenext', () => {
  const failures = []
  for (const dir of packages) {
    const dist = join(dir, 'dist')
    if (!existsSync(dist)) continue
    for (const file of typeFiles(dist)) {
      for (const specifier of specifiers(file)) {
        if (!specifier.startsWith('.')) continue
        const result = ts.resolveModuleName(
          specifier,
          file,
          options,
          ts.sys,
          undefined,
          undefined,
          ts.ModuleKind.ESNext,
        )
        if (result.resolvedModule === undefined) {
          failures.push(`${relative(root, file)}: '${specifier}'`)
        }
      }
    }
  }
  assert.deepEqual(
    failures,
    [],
    `Add the extension (.js) to these imports:\n${failures.join('\n')}`,
  )
})

test('the type entry of each export of each package exists', () => {
  for (const dir of packages) {
    const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    for (const [subpath, target] of Object.entries(manifest.exports ?? {})) {
      if (typeof target !== 'object' || target === null || !('types' in target)) continue
      const types = join(dir, target.types)
      assert.ok(existsSync(types), `${manifest.name} ${subpath}: ${target.types} is missing`)
    }
  }
})
