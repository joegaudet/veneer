// Serves the build of the demos (`.vercel/output`) on one local port, with the routes of Vercel:
// the static files, the sidecar function at /api, and the host function for each other path.
// The gate test uses it, so it tests the files that Vercel deploys.
//
//   node demos/serve.mjs     http://127.0.0.1:4300, framed by `pnpm site:serve` (port 4173)
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const out = join(dirname(fileURLToPath(import.meta.url)), '.vercel', 'output')
const TYPES = { '.css': 'text/css', '.js': 'text/javascript' }

export async function serveDemos({ parentOrigin, port = 0 }) {
  const load = async path =>
    (await import(pathToFileURL(join(out, 'functions', path)).href)).default
  const host = await load('host.func/index.mjs')
  const sidecar = await load('api/sidecar.func/index.mjs')
  const context = await load('api/context.func/index.mjs')
  const statics = resolve(out, 'static')

  const server = createServer((request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname))
    const file = join(statics, path)
    if (file.startsWith(statics) && existsSync(file) && statSync(file).isFile()) {
      response.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream')
      return response.end(readFileSync(file))
    }
    if (/^\/api\/context\/(render|island|health)$/.test(path)) return context(request, response)
    if (/^\/api\/(render|island|health)$/.test(path)) return sidecar(request, response)
    return host(request, response)
  })
  await new Promise(done => server.listen(port, '127.0.0.1', done))
  const origin = `http://127.0.0.1:${server.address().port}`
  // The host function reads these on its first request.
  process.env['DEMO_PARENT_ORIGIN'] = parentOrigin
  process.env['VENEER_SIDECAR_URL'] = `${origin}/api`
  // A new token for each run, as the secret of the Vercel project.
  process.env['VENEER_SIDECAR_TOKEN'] ??= randomBytes(32).toString('hex')
  return { origin, close: () => new Promise(done => server.close(done)) }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { origin } = await serveDemos({ parentOrigin: 'http://127.0.0.1:4173', port: 4300 })
  console.log(`demos: ${origin}/ssr/1`)
}
