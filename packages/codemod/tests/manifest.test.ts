// `veneer manifest <module> --out <file>`: the manifest of the server functions of a module. The
// test runs the build (`pnpm build` runs before the unit tests in `pnpm gate`).
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url))
const ssr = new URL('../../ssr/', import.meta.url)
// The six functions of the fixture, declared with Zod. Node loads the TypeScript module itself.
const fixtureFunctions = fileURLToPath(new URL('tests/functions/fixture-functions.ts', ssr))
const manifestText = readFileSync(new URL('tests/fixtures/function-manifest.json', ssr), 'utf8')

let temp = ''
beforeEach(() => {
  temp = mkdtempSync(join(tmpdir(), 'veneer-manifest-'))
})
afterEach(() => {
  rmSync(temp, { recursive: true, force: true })
})

const veneer = (...args: string[]) =>
  spawnSync(process.execPath, [cli, ...args], { cwd: temp, encoding: 'utf8' })

/** A module in the temporary folder with one export of a function with no args. */
function moduleWith(exportName: string): string {
  const path = join(temp, 'functions.mjs')
  const schema = (json: object) =>
    `{ '~standard': { version: 1, vendor: 'test', jsonSchema: { input: () => (${JSON.stringify(json)}), output: () => (${JSON.stringify(json)}) } } }`
  writeFileSync(
    path,
    `import { serverFunction } from ${JSON.stringify(new URL('dist/index.js', ssr).href)}
export const ${exportName} = serverFunction({
  args: ${schema({ type: 'object', properties: {} })},
  result: ${schema({ type: 'null' })},
  run: () => null,
})
`,
  )
  return path
}

describe('veneer manifest', () => {
  it('writes the manifest of the fixture functions, byte for byte', () => {
    const result = veneer('manifest', fixtureFunctions, '--out', 'server-functions.json')
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
    expect(readFileSync(join(temp, 'server-functions.json'), 'utf8')).toBe(manifestText)
    expect(result.stdout).toBe(
      'veneer manifest: wrote 6 functions to server-functions.json: bad-result, create-comment, echo, fail, leak, nothing\n',
    )
  })

  it('gives the wire name of an export in kebab case', () => {
    expect(veneer('manifest', moduleWith('postComment'), '--out', 'm.json').status).toBe(0)
    expect(JSON.parse(readFileSync(join(temp, 'm.json'), 'utf8')).functions[0].name).toBe(
      'post-comment',
    )
  })

  it('refuses an export name that is not in camel case, and writes no file', () => {
    const result = veneer('manifest', moduleWith('post_comment'), '--out', 'm.json')
    expect(result.status).toBe(1)
    expect(result.stderr).toBe(
      'veneer manifest: the export "post_comment" must have a name in camel case, for example createComment\n',
    )
    expect(existsSync(join(temp, 'm.json'))).toBe(false)
  })

  it('refuses a module with no server function', () => {
    const path = join(temp, 'empty.mjs')
    writeFileSync(path, 'export const a = 1\n')
    const result = veneer('manifest', path, '--out', 'm.json')
    expect(result.status).toBe(1)
    expect(result.stderr).toBe(
      `veneer manifest: ${path} exports no server function (serverFunction of @veneer-ts/ssr)\n`,
    )
  })

  it('needs a module and --out', () => {
    expect(veneer('manifest', '--out', 'm.json').status).toBe(2)
    expect(veneer('manifest', fixtureFunctions).stderr).toMatch(/^veneer: manifest needs --out/)
  })
})
