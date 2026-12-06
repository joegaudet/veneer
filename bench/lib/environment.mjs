// The environment of a benchmark run: the machine, the operating system, Node, and the version
// of each package that a variant uses. The harness writes it into the result file.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import os from 'node:os'
import { dirname, join } from 'node:path'
import { BENCH } from './processes.mjs'

/** The version of package `name` as Node finds it from `directory` (node_modules up the tree). */
function versionFrom(directory, name) {
  for (let dir = directory; ; dir = dirname(dir)) {
    const manifest = join(dir, 'node_modules', name, 'package.json')
    if (existsSync(manifest)) return JSON.parse(readFileSync(manifest, 'utf8')).version
    if (dirname(dir) === dir) return null
  }
}

/** The real folder of package `name` of `directory` (pnpm links each package). */
function packageDir(directory, name) {
  return realpathSync(join(directory, 'node_modules', name))
}

function readText(path) {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return null
  }
}

function osName() {
  const release = readText('/etc/os-release')
  const pretty = release && /^PRETTY_NAME="?([^"\n]*)"?/m.exec(release)
  return pretty ? pretty[1] : `${os.type()} ${os.release()}`
}

/**
 * The SHA-256 of the JavaScript files of packages/ssr/dist: the host code and the sidecar CLI
 * that the benchmark runs. The repository can have changes that are not committed.
 */
function ssrDistHash() {
  const dist = join(packageDir(BENCH, '@veneer-ts/ssr'), 'dist')
  const hash = createHash('sha256')
  for (const name of readdirSync(dist)
    .filter(file => file.endsWith('.js'))
    .sort())
    hash.update(name).update(readFileSync(join(dist, name)))
  return hash.digest('hex').slice(0, 16)
}

function git(...args) {
  const result = spawnSync('git', args, { cwd: BENCH, encoding: 'utf8' })
  return result.status === 0 ? result.stdout.trim() : null
}

/** The packages of each variant, with the versions that the lockfile installed. */
export function packageVersions() {
  const fastbootApp = join(BENCH, 'fastboot')
  const fromApp = names =>
    Object.fromEntries(names.map(name => [name, versionFrom(fastbootApp, name)]))
  const fromBench = names => Object.fromEntries(names.map(name => [name, versionFrom(BENCH, name)]))
  const ssr = packageDir(BENCH, '@veneer-ts/ssr')
  return {
    fastbootBuild: fromApp([
      'ember-cli',
      'ember-source',
      'ember-cli-fastboot',
      'ember-cli-babel',
      'ember-cli-htmlbars',
      'ember-template-imports',
      'ember-auto-import',
      'ember-resolver',
      'ember-load-initializers',
      'loader.js',
      'webpack',
      'ember-cli-terser',
      'broccoli-asset-rev',
      '@embroider/macros',
      '@ember/optional-features',
      '@glimmer/component',
      '@babel/core',
    ]),
    fastbootServer: {
      fastboot: versionFrom(BENCH, 'fastboot'),
      'simple-dom (of fastboot)': versionFrom(packageDir(BENCH, 'fastboot'), 'simple-dom'),
    },
    veneerBuild: fromBench([
      'ember-source',
      '@glimmer/component',
      'esbuild',
      '@babel/core',
      'babel-plugin-ember-template-compilation',
      'content-tag',
    ]),
    veneerServer: {
      '@veneer-ts/ssr': versionFrom(BENCH, '@veneer-ts/ssr'),
      'simple-dom (of @veneer-ts/ssr)': versionFrom(ssr, 'simple-dom'),
      '@simple-dom/serializer': versionFrom(ssr, '@simple-dom/serializer'),
    },
  }
}

/** The machine, the system, Node and the packages. */
export function environment() {
  const cpus = os.cpus()
  return {
    machine: {
      hostname: os.hostname(),
      cpuModel: cpus[0]?.model ?? null,
      cpus: cpus.length,
      availableParallelism: os.availableParallelism(),
      cgroupCpuMax: readText('/sys/fs/cgroup/cpu.max')?.trim() ?? null,
      memoryGiB: Math.round((os.totalmem() / 1024 ** 3) * 10) / 10,
      os: osName(),
      kernel: os.release(),
      arch: os.arch(),
      loadAverageAtStart: os.loadavg(),
    },
    node: {
      version: process.version,
      v8: process.versions.v8,
    },
    repository: {
      commit: git('rev-parse', 'HEAD'),
      // The benchmark uses the build of packages/ssr (dist). A change that is not committed
      // shows here.
      packagesSsrChanged: git('status', '--porcelain', '--', '../packages/ssr') !== '',
      packagesSsrDistSha256: ssrDistHash(),
    },
    packages: packageVersions(),
  }
}
