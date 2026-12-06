// The editor path of Glint: tsserver with the Glint tsserver plugin, as the Glint VS Code
// extension runs it (`--globalPlugins`, see upstream/glint/packages/vscode/package.json,
// `typescriptServerPlugins`, and the test harness
// upstream/glint/test-packages/test-utils/src/shared-test-workspace.ts). With `--veneer`, the
// tsconfig.json of app-ls/ also lists the prototype plugin `veneer-glint-tsserver-plugin`.
//
// Run: env -u NODE_PATH node glint/test-tsserver.mjs           (stock Glint)
//      env -u NODE_PATH node glint/test-tsserver.mjs --veneer  (Glint with the Veneer rewrite)
import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeFileSync, readFileSync, mkdirSync, cpSync } from 'node:fs'
import assert from 'node:assert/strict'

const here = dirname(fileURLToPath(import.meta.url))
// tsserver finds a plugin only in <probe location>/node_modules, so copy it there.
mkdirSync(join(here, 'probe/node_modules'), { recursive: true })
cpSync(join(here, 'tsserver-plugin'), join(here, 'probe/node_modules/veneer-glint-tsserver-plugin'), { recursive: true })
const veneer = process.argv.includes('--veneer')
const app = join(here, 'app-ls')
const tsconfig = JSON.parse(readFileSync(join(app, 'tsconfig.json'), 'utf8'))
tsconfig.compilerOptions.plugins = veneer ? [{ name: 'veneer-glint-tsserver-plugin' }] : []
writeFileSync(join(app, 'tsconfig.json'), JSON.stringify(tsconfig, null, 2) + '\n')

const server = spawn(
  process.execPath,
  [
    join(here, '../node_modules/typescript/lib/tsserver.js'),
    '--disableAutomaticTypingAcquisition',
    '--globalPlugins', '@glint/tsserver-plugin',
    '--pluginProbeLocations', join(here, 'probe'),
    '--logVerbosity', 'normal',
    '--logFile', join(here, veneer ? 'tsserver-veneer.log' : 'tsserver-stock.log'),
  ],
  { cwd: app, stdio: ['pipe', 'pipe', 'inherit'] },
)

let seq = 1
const pending = new Map()
let buffer = Buffer.alloc(0)
server.stdout.on('data', chunk => {
  buffer = Buffer.concat([buffer, chunk])
  for (;;) {
    const header = buffer.indexOf('\r\n\r\n')
    if (header < 0) return
    const length = Number(/Content-Length: (\d+)/.exec(buffer.subarray(0, header).toString())[1])
    if (buffer.length < header + 4 + length) return
    const message = JSON.parse(buffer.subarray(header + 4, header + 4 + length).toString())
    buffer = buffer.subarray(header + 4 + length)
    if (message.type === 'response' && pending.has(message.request_seq)) {
      pending.get(message.request_seq)(message)
      pending.delete(message.request_seq)
    }
  }
})
function request(command, args) {
  const id = seq++
  server.stdin.write(JSON.stringify({ seq: id, type: 'request', command, arguments: args }) + '\n')
  return new Promise(resolve => pending.set(id, resolve))
}

const file = name => join(app, 'src', name)
await request('updateOpen', {
  changedFiles: [],
  closedFiles: [],
  openFiles: ['veneer-forms.gts', 'broken.gts', 'errors.gts', 'control.gts'].map(name => ({
    file: file(name),
    fileContent: readFileSync(file(name), 'utf8'),
  })),
})

const diagnostics = async name => {
  const syntax = await request('syntacticDiagnosticsSync', { file: file(name) })
  const semantic = await request('semanticDiagnosticsSync', { file: file(name) })
  return [...(syntax.body ?? []), ...(semantic.body ?? [])].map(
    d => `${d.start.line},${d.start.offset} TS${d.code}: ${d.text.split('\n')[0].slice(0, 90)}`,
  )
}
const quickinfo = async (name, line, offset) =>
  (await request('quickinfo', { file: file(name), line, offset })).body?.displayString ?? null
const definition = async (name, line, offset) =>
  ((await request('definition', { file: file(name), line, offset })).body ?? []).map(
    d => `${d.file.slice(app.length + 1)}:${d.start.line}:${d.start.offset}`,
  )

const result = {
  'diagnostics veneer-forms.gts': await diagnostics('veneer-forms.gts'),
  'diagnostics broken.gts': await diagnostics('broken.gts'),
  'diagnostics errors.gts': await diagnostics('errors.gts'),
  // Line 13: <Badge @label={{`${@count} new`}} />, "count" at offset 25.
  'hover @count in a template string (13:26)': await quickinfo('veneer-forms.gts', 13, 26),
  // Line 14: <People @people={{["Tom" "Katie" @person]}} />, "person" at offset 39.
  'hover @person in [a b] (14:40)': await quickinfo('veneer-forms.gts', 14, 40),
  // Line 12: <Sorter @sort={{ {key: "date", dir: "desc"} }} />, "key" at offset 23.
  'hover key in { key: } (12:24)': await quickinfo('veneer-forms.gts', 12, 24),
  // Line 15: <Greet @greeting={{hello="Hello" target="world"}} />, "hello" at offset 25.
  'hover hello in {{k=v}} (15:26)': await quickinfo('veneer-forms.gts', 15, 26),
  // Line 17: <p>Hello {{this.#target}} ..., "#target" at offset 21.
  'hover this.#target (17:23)': await quickinfo('veneer-forms.gts', 17, 23),
  'definition of @person (14:40)': await definition('veneer-forms.gts', 14, 40),
  'definition of <Sorter> (12:7)': await definition('veneer-forms.gts', 12, 7),
  'definition of this.#target (17:23)': await definition('veneer-forms.gts', 17, 23),
  // The control file has only stock syntax. Line 15: <People @people={{array "Tom" "Katie" @person}} />.
  'control: hover @person (15:46)': await quickinfo('control.gts', 15, 46),
  'control: definition of @person (15:46)': await definition('control.gts', 15, 46),
  'control: hover key= (13:28)': await quickinfo('control.gts', 13, 28),
}
server.kill()
console.log(JSON.stringify(result, null, 2))

if (veneer) {
  assert.deepEqual(result['diagnostics veneer-forms.gts'], [])
  assert.deepEqual(result['diagnostics broken.gts'].map(d => d.split(':')[0]), ['6,33 TS2339'])
  assert.deepEqual(result['diagnostics errors.gts'].map(d => d.split(':')[0]), ['6,15 TS2322', '7,36 TS2322', '8,13 TS2741'])
  assert.match(result['hover @count in a template string (13:26)'], /count: number/)
  assert.match(result['hover @person in [a b] (14:40)'], /person: string/)
  assert.match(result['hover key in { key: } (12:24)'], /key: string/)
  assert.match(result['hover hello in {{k=v}} (15:26)'], /hello: string/)
  assert.deepEqual(result['definition of @person (14:40)'], ['src/veneer-forms.gts:4:77'])
  assert.deepEqual(result['definition of <Sorter> (12:7)'], ['src/parts.gts:12:14'])
  // The same answers as for the stock syntax of the control file.
  assert.match(result['control: hover @person (15:46)'], /person: string/)
  assert.deepEqual(result['control: definition of @person (15:46)'], ['src/control.gts:5:73'])
  console.log('OK')
}
