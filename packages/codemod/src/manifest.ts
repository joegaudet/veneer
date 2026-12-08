// `veneer manifest <module> --out <file>`: the manifest of the server functions of a Node host.
// It imports the module, takes each export that `serverFunction` made, and writes the bytes of
// `manifestJson`. Node loads a TypeScript module itself (type stripping).
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { functionManifest, ManifestError, manifestJson } from '@veneer-ts/ssr'

/**
 * Writes the manifest of the server functions of `modulePath` to `out`, and returns the names of
 * the functions on the wire. It throws a `ManifestError` for a schema that the manifest cannot
 * have, and for a module with no server function. It writes no file then.
 */
export async function writeFunctionManifest(modulePath: string, out: string): Promise<string[]> {
  const module = (await import(pathToFileURL(resolve(modulePath)).href)) as Record<string, unknown>
  const manifest = functionManifest(module)
  if (manifest.functions.length === 0)
    throw new ManifestError(
      `${modulePath} exports no server function (serverFunction of @veneer-ts/ssr)`,
    )
  writeFileSync(resolve(out), manifestJson(manifest))
  return manifest.functions.map(entry => entry.name).sort()
}
