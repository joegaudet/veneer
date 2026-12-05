#!/usr/bin/env node
// Prints the ember-source versions that have no Veneer build yet, as JSON:
// [{ "tag": "beta", "version": "7.5.0-beta.4" }]. In GitHub Actions it also writes the list to
// the `builds` output, for the build matrix of ember-source.yml.
import { spawnSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { UPSTREAM, planBuilds } from './lib.mjs'
import { publishedVersions } from './build.mjs'

const view = spawnSync('npm', ['view', UPSTREAM, 'dist-tags', '--json'], { encoding: 'utf8' })
if (view.status !== 0) {
  console.error(view.stderr)
  process.exit(1)
}
const plan = planBuilds(JSON.parse(view.stdout), publishedVersions())
const json = JSON.stringify(plan)
console.log(json)
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `builds=${json}\n`)
