import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import {
  emberTag,
  emberVersionOf,
  parsePatch,
  planBuilds,
  readPatches,
  rewriteManifest,
  veneerVersion,
} from './lib.mjs'

const patches = fileURLToPath(new URL('./patches', import.meta.url))

test('the ember.js tag of a version', () => {
  assert.equal(emberTag('7.4.2'), 'v7.4.2-ember-source')
})

test('each patch in the folder names its upstream and the files it changes', () => {
  const list = readPatches(patches)
  assert.deepEqual(
    list.map(patch => [patch.name, patch.optional]),
    [
      ['0001-create-context.patch', false],
      ['0002-create-context-type-tests.patch', true],
      ['0003-skip-new-url-without-scheme.patch', true],
    ],
  )
  for (const patch of list.slice(0, 2)) assert.match(patch.upstream, /RFC 1200/)
  assert.match(list[2].upstream, /ember\.js\/pull\/21826/)
  assert.deepEqual(list[2].files, [
    'packages/@glimmer-workspace/integration-tests/test/sanitized-values-test.ts',
    'packages/@glimmer/runtime/lib/dom/sanitized-values.ts',
  ])
  assert.ok(list[0].files.includes('packages/@ember/helper/index.ts'))
  assert.deepEqual(list[1].files, ['type-tests/@ember/helper-tests.ts'])
})

test('a patch with no upstream line is an error', () => {
  assert.throws(() => parsePatch('x.patch', 'Fixes a thing\n\ndiff --git a/x b/x\n'), /upstream/)
  assert.throws(() => parsePatch('x.patch', 'Upstream: PR 1\n'), /no diff/)
})

test('the version of a Veneer build', () => {
  assert.equal(veneerVersion('7.4.2'), '7.4.2-veneer.1')
  assert.equal(
    veneerVersion('7.4.2', ['7.4.2-veneer.1', '7.4.2-veneer.3', '7.4.1-veneer.9']),
    '7.4.2-veneer.4',
  )
  assert.equal(veneerVersion('7.5.0-beta.4'), '7.5.0-beta.4.veneer.1')
  assert.equal(veneerVersion('7.5.0-beta.4', ['7.5.0-beta.4.veneer.2']), '7.5.0-beta.4.veneer.3')
  assert.throws(() => veneerVersion('latest'), /not an ember-source version/)
})

test('the ember-source version of a Veneer build', () => {
  assert.equal(emberVersionOf('7.4.2-veneer.2'), '7.4.2')
  assert.equal(emberVersionOf('7.5.0-beta.4.veneer.1'), '7.5.0-beta.4')
  assert.equal(emberVersionOf('7.4.2'), undefined)
})

test('the plan builds each tracked version that has no Veneer build', () => {
  const distTags = { latest: '7.4.2', beta: '7.5.0-beta.4', alpha: '7.6.0-alpha.5', lts: '6.12.1' }
  assert.deepEqual(planBuilds(distTags, ['7.4.2-veneer.1']), [
    { tag: 'beta', version: '7.5.0-beta.4' },
    { tag: 'alpha', version: '7.6.0-alpha.5' },
  ])
  // One build when two tags point at one version.
  assert.deepEqual(planBuilds({ latest: '7.4.2', beta: '7.4.2' }, []), [
    { tag: 'latest', version: '7.4.2' },
  ])
})

test('the manifest of the patched package', () => {
  const upstream = {
    name: 'ember-source',
    version: '7.4.2',
    exports: { './*': './dist/prod/packages/*' },
    'ember-addon': { main: 'lib/index.js' },
  }
  const manifest = rewriteManifest(upstream, {
    version: '7.4.2-veneer.1',
    patches: [{ name: '0001-create-context.patch', upstream: 'RFC 1200' }],
  })
  assert.equal(manifest.name, '@veneer-ts/ember-source')
  assert.equal(manifest.version, '7.4.2-veneer.1')
  assert.deepEqual(manifest.exports, upstream.exports)
  assert.deepEqual(manifest['ember-addon'], upstream['ember-addon'])
  assert.deepEqual(manifest.veneer, {
    upstream: { name: 'ember-source', version: '7.4.2', tag: 'v7.4.2-ember-source' },
    patches: [{ name: '0001-create-context.patch', upstream: 'RFC 1200' }],
  })
  assert.throws(
    () => rewriteManifest({ name: 'other' }, { version: '1', patches: [] }),
    /expected ember-source/,
  )
})
