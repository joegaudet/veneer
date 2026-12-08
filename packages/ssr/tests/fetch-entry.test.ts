// `@veneer-ts/ssr/fetch`, `@veneer-ts/hono` and `@veneer-ts/next` must load in a runtime with no
// Node API: Deno, Cloudflare Workers (workerd) and the Vercel Edge runtime. This test bundles
// the built `dist` of each one with esbuild for the `neutral` platform. A plugin records each
// import of a Node built-in (`node:http`, or `http`) in the graph of modules, also when tree
// shaking then removes the import from the output: a Worker build resolves each import before
// it removes one, so the import alone makes the build fail. The test also reads the imports
// that stay in the output. It reads `dist`: run `pnpm build` first.
// esbuild API: https://esbuild.github.io/api/#platform, https://esbuild.github.io/plugins/#on-resolve
// and https://esbuild.github.io/api/#metafile
import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import * as fetchEntry from '@veneer-ts/ssr/fetch'
import * as rootEntry from '@veneer-ts/ssr'

const packages = fileURLToPath(new URL('../..', import.meta.url))
const builtins = new Set(builtinModules)

/** True for a Node built-in: each `node:` name, and each bare name of `builtinModules`. */
const isNodeBuiltin = (path: string): boolean => path.startsWith('node:') || builtins.has(path)

/**
 * The Node built-ins of the bundle of `entry`: `graph` has each import of one in each module
 * (`http from ssr/dist/chunk.js`), and `output` has each one that stays in the bundle.
 */
async function nodeImports(entry: string): Promise<{ graph: string[]; output: string[] }> {
  const path = `${packages}${entry}`
  expect(existsSync(path), `${entry} is missing: run pnpm build first`).toBe(true)
  const graph: string[] = []
  const result = await build({
    entryPoints: [path],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    metafile: true,
    logLevel: 'silent',
    plugins: [
      {
        name: 'record-node-builtins',
        setup(build) {
          build.onResolve({ filter: /.*/ }, args => {
            if (!isNodeBuiltin(args.path)) return undefined
            graph.push(`${args.path} from ${relative(packages, args.importer)}`)
            return { path: args.path, external: true }
          })
        },
      },
    ],
  })
  const output = Object.values(result.metafile.outputs).flatMap(file =>
    file.imports.filter(item => item.external && isNodeBuiltin(item.path)).map(item => item.path),
  )
  return { graph, output }
}

describe('the bundles for a runtime with no Node API', () => {
  it('find the Node import of the root entry of @veneer-ts/ssr (the control)', async () => {
    // The root entry exports `createSidecar`. tsup removes the `node:` prefix, so the build
    // imports `http`.
    const { graph } = await nodeImports('ssr/dist/index.js')
    expect(graph).toContainEqual(expect.stringMatching(/^http from ssr\/dist\//))
  })

  it.each(['ssr/dist/fetch.js', 'hono/dist/index.js', 'next/dist/index.js'])(
    '%s imports no Node built-in',
    async entry => {
      expect(await nodeImports(entry)).toEqual({ graph: [], output: [] })
    },
  )
})

/** The exports of the root entry that need Node: the sidecar and the Node request bridge. */
const NODE_ONLY = [
  'createSidecar',
  'createSidecarHandler',
  'functionsMiddleware',
  'nodeFunctionRequest',
  'sendFunctionResponse',
]

describe('@veneer-ts/ssr/fetch', () => {
  it('has each export of the root entry, but the Node sidecar', () => {
    expect(Object.keys(fetchEntry).sort()).toEqual(
      Object.keys(rootEntry)
        .filter(name => !NODE_ONLY.includes(name))
        .sort(),
    )
    expect(fetchEntry.createVeneerHost).toBe(rootEntry.createVeneerHost)
    expect(fetchEntry.RendererUnavailableError).toBe(rootEntry.RendererUnavailableError)
  })

  it('leaves the root entry with each of its exports', () => {
    expect(Object.keys(rootEntry).sort()).toEqual([
      'DEFAULT_FORWARD_HEADERS',
      'DEFAULT_SIDECAR_URL',
      'FORM_CONTENT_TYPE',
      'FORM_COOKIE',
      'FORM_COOKIE_DELETE',
      'FORM_COOKIE_DELETE_SECURE',
      'FORM_COOKIE_SECURE',
      'FUNCTION_PREFIX',
      'FunctionCallError',
      'FunctionResultError',
      'ISLAND_NAME',
      'IslandNotFoundError',
      'MAX_FORM_COOKIE_JSON_BYTES',
      'MAX_FUNCTION_BODY_BYTES',
      'MAX_FUNCTION_DEPTH',
      'ManifestError',
      'PROPS_MEDIA_TYPE',
      'RenderRefusedError',
      'RenderRequestError',
      'RendererUnavailableError',
      'STATE_ID',
      'UnsafeRedirectError',
      'camelToKebab',
      'checkFunctionArgs',
      'createFunctionHandler',
      'createSidecar',
      'createSidecarClient',
      'createSidecarHandler',
      'createVeneerHost',
      'fallbackPageHtml',
      'formArgs',
      'formCookie',
      'formValues',
      'forwardedHeaders',
      'functionManifest',
      'functionResultJson',
      'functionsMiddleware',
      'isFunctionName',
      'isRendererUnavailable',
      'isServerFunction',
      'islandMarkup',
      'kebabToCamel',
      'kebabToSnake',
      'manifestJson',
      'nodeFunctionRequest',
      'pageHtml',
      'parseFormBody',
      'parseFormState',
      'parseFunctionBody',
      'parseFunctionCall',
      'parseIslandRequest',
      'parseManifest',
      'parseRenderRequest',
      'propsAnswer',
      'readFormCookie',
      'renameKeys',
      'returnPath',
      'sendFunctionResponse',
      'serverFunction',
      'shapeResult',
      'snakeToKebab',
      'stateScript',
      'wantsProps',
    ])
  })
})
