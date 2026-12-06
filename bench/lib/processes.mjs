// Starts and stops the server processes of a variant, and reads their memory.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import net from 'node:net'
import { fileURLToPath } from 'node:url'

export const BENCH = fileURLToPath(new URL('..', import.meta.url))
const PROBE = new URL('./probe.mjs', import.meta.url).href
const READY = /listening on http:\/\/127\.0\.0\.1:(\d+)/

/**
 * The environment of each server process: the same for each variant, and no variable of the
 * shell. For example, NODE_OPTIONS of a machine can set a different heap limit, and NODE_PATH
 * can change the module resolution.
 */
export function serverEnvironment(extra) {
  return { PATH: process.env.PATH ?? '', NODE_ENV: 'production', LANG: 'C.UTF-8', ...extra }
}

/** A free TCP port on 127.0.0.1. */
export async function freePort() {
  const server = net.createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  server.close()
  await once(server, 'close')
  return port
}

/**
 * Starts `node --expose-gc --import lib/probe.mjs <script> <args>` with the Node of the
 * harness. `--expose-gc` only adds the global `gc()` for the probe. `ready` resolves when the
 * process writes its "listening on" line.
 */
export function startProcess({ name, script, args = [], env = {} }) {
  const child = spawn(process.execPath, ['--expose-gc', '--import', PROBE, script, ...args], {
    cwd: BENCH,
    env: serverEnvironment(env),
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  })
  let stdout = ''
  let stderr = ''
  child.stderr.on('data', chunk => {
    stderr = (stderr + chunk).slice(-20_000)
  })
  const ready = new Promise((resolve, reject) => {
    child.stdout.on('data', chunk => {
      stdout = (stdout + chunk).slice(-20_000)
      const match = READY.exec(stdout)
      if (match) resolve({ port: Number(match[1]), at: performance.now() })
    })
    child.on('exit', code =>
      reject(new Error(`${name} stopped (code ${code}) before it was ready:\n${stderr}`)),
    )
  })
  ready.catch(() => {})

  return {
    name,
    child,
    ready,
    stderr: () => stderr,
    /** `process.memoryUsage()` of the process, from lib/probe.mjs; after a full GC with `gc`. */
    async memory({ gc = false } = {}) {
      const answer = once(child, 'message')
      child.send(gc ? 'bench:memory-after-gc' : 'bench:memory')
      const [message] = await answer
      return message.memory
    },
    /** Sends SIGTERM and waits for the exit. SIGKILL after 5 s. */
    async stop() {
      if (child.exitCode !== null || child.signalCode !== null) return
      const exited = once(child, 'exit')
      child.kill('SIGTERM')
      const timer = setTimeout(() => child.kill('SIGKILL'), 5000)
      await exited
      clearTimeout(timer)
    },
  }
}
