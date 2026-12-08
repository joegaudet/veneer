#!/usr/bin/env node
// Builds @veneer-ts/ember-source: ember-source at one version, with the patches in patches/.
//
//   node ember-source/build.mjs --version 7.4.2                  # clone, patch, build, pack
//   node ember-source/build.mjs --version 7.4.2 --apply-only     # clone and patch only
//
// Options: --repo (default the ember.js repository on GitHub, or a local clone), --work (the
// folder for the clone, default tmp/ember-source), --out (the folder for the tarball, default
// ember-source/dist). The ember-source.yml workflow runs this script. The build of ember.js
// takes some minutes and needs the pnpm version of ember.js, which corepack gives.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { PACKAGE, emberTag, readPatches, rewriteManifest, veneerVersion } from './lib.mjs'

const here = fileURLToPath(new URL('.', import.meta.url))

function run(command, args, cwd, env) {
  console.log(`$ ${command} ${args.join(' ')}`)
  const { status } = spawnSync(command, args, { cwd, env, stdio: 'inherit' })
  if (status !== 0) throw new Error(`${command} ${args.join(' ')} failed (${status})`)
}

function tries(command, args, cwd) {
  return spawnSync(command, args, { cwd, stdio: 'ignore' }).status === 0
}

/** The versions of @veneer-ts/ember-source on npm. None when the package is not on npm. */
export function publishedVersions() {
  const result = spawnSync('npm', ['view', PACKAGE, 'versions', '--json'], { encoding: 'utf8' })
  if (result.status !== 0) return []
  const value = JSON.parse(result.stdout || '[]')
  return Array.isArray(value) ? value : [value]
}

/**
 * The env for the ember.js build. The scripts of ember.js run a bare `pnpm`, which must be the
 * pnpm that ember.js pins, not the first pnpm on PATH (in CI, the pnpm of this repository). A
 * corepack shim of pnpm in `binDir`, first on PATH, gives the pinned version.
 */
export function pinnedPnpmEnv(binDir, env = process.env) {
  mkdirSync(binDir, { recursive: true })
  run('corepack', ['enable', '--install-directory', binDir, 'pnpm'], undefined, env)
  return { ...env, PATH: `${binDir}${delimiter}${env.PATH}`, COREPACK_ENABLE_DOWNLOAD_PROMPT: '0' }
}

/** Applies each patch. Stops at a required patch that does not apply. */
export function applyPatches(dir, patches, patchDir) {
  const applied = []
  for (const patch of patches) {
    const file = join(patchDir, patch.name)
    if (tries('git', ['apply', '--check', file], dir)) {
      run('git', ['apply', file], dir)
      applied.push(patch)
    } else if (patch.optional) {
      console.log(`skip ${patch.name}: it does not apply, and it is optional`)
    } else {
      throw new Error(
        `${patch.name} does not apply. If upstream merged it (${patch.upstream}), remove the patch.`,
      )
    }
  }
  return applied
}

function main() {
  const { values } = parseArgs({
    options: {
      version: { type: 'string' },
      repo: { type: 'string', default: 'https://github.com/emberjs/ember.js.git' },
      work: { type: 'string', default: 'tmp/ember-source' },
      out: { type: 'string', default: join(here, 'dist') },
      'apply-only': { type: 'boolean', default: false },
    },
  })
  if (!values.version) {
    console.error(
      'usage: node ember-source/build.mjs --version <ember-source version> [--apply-only]',
    )
    process.exit(2)
  }
  const tag = emberTag(values.version)
  const dir = resolve(values.work, tag)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(resolve(values.work), { recursive: true })
  run('git', [
    '-c',
    'advice.detachedHead=false',
    'clone',
    '--depth',
    '1',
    '--branch',
    tag,
    values.repo,
    dir,
  ])

  const applied = applyPatches(dir, readPatches(join(here, 'patches')), join(here, 'patches'))
  console.log(`applied: ${applied.map(patch => patch.name).join(', ')}`)
  if (values['apply-only']) return

  const env = pinnedPnpmEnv(resolve(values.work, '.corepack-bin'))
  run('corepack', ['pnpm', 'install', '--frozen-lockfile'], dir, env)
  run('corepack', ['pnpm', 'build'], dir, env)
  // The patch must be in the build: @ember/helper exports createContext.
  const helper = readFileSync(join(dir, 'dist/prod/packages/@ember/helper/index.js'), 'utf8')
  if (!/\bcreateContext\b/.test(helper)) throw new Error('the build has no createContext')

  const manifestFile = join(dir, 'package.json')
  const upstream = JSON.parse(readFileSync(manifestFile, 'utf8'))
  const version = veneerVersion(upstream.version, publishedVersions())
  writeFileSync(
    manifestFile,
    `${JSON.stringify(rewriteManifest(upstream, { version, patches: applied }), null, 2)}\n`,
  )

  mkdirSync(values.out, { recursive: true })
  run('npm', ['pack', '--ignore-scripts', '--pack-destination', resolve(values.out)], dir)
  const tarball = `veneer-ts-ember-source-${version}.tgz`
  const record = { name: PACKAGE, version, upstream: upstream.version, tarball, patches: applied }
  writeFileSync(join(values.out, 'build.json'), `${JSON.stringify(record, null, 2)}\n`)
  console.log(`built ${PACKAGE}@${version}: ${join(values.out, tarball)}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch (error) {
    console.error(`ember-source build: ${error.message}`)
    process.exit(1)
  }
}
