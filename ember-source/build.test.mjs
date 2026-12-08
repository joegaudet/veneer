import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { pinnedPnpmEnv } from './build.mjs'

// In CI, the pnpm of this repository is first on PATH. The ember.js build runs a bare `pnpm` in
// its scripts, under `corepack pnpm`. That pnpm must be the version that ember.js pins.
test('a bare pnpm in a script of the build is the version that the checkout pins', () => {
  const dir = mkdtempSync(join(tmpdir(), 'veneer-pnpm-'))
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({
      name: 'pinned',
      private: true,
      packageManager: 'pnpm@10.33.2',
      scripts: { v: 'pnpm --version' },
    }),
  )
  const wrong = join(dir, 'wrong')
  mkdirSync(wrong)
  writeFileSync(join(wrong, 'pnpm'), '#!/bin/sh\necho wrong pnpm\nexit 1\n')
  chmodSync(join(wrong, 'pnpm'), 0o755)
  const env = { ...process.env, PATH: `${wrong}${delimiter}${process.env.PATH}` }
  const result = spawnSync('corepack', ['pnpm', '--silent', 'run', 'v'], {
    cwd: dir,
    env: pinnedPnpmEnv(join(dir, '.bin'), env),
    encoding: 'utf8',
  })
  assert.equal(result.stdout.trim(), '10.33.2', result.stderr)
})
