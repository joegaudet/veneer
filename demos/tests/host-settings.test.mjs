import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sidecarSettings } from '../host/settings.mjs'

test('on Vercel, the host calls the sidecar of its own deployment, with the bypass header', async () => {
  const seen = []
  const fake = async (url, init) => (
    seen.push([url, new Headers(init?.headers)]),
    new Response('ok')
  )
  const settings = sidecarSettings(
    { VERCEL_URL: 'veneer-demos-abc.vercel.app', VERCEL_AUTOMATION_BYPASS_SECRET: 's3cret' },
    fake,
  )
  assert.equal(settings.sidecarUrl, 'https://veneer-demos-abc.vercel.app/api')
  await settings.fetch('https://veneer-demos-abc.vercel.app/api/render', {
    headers: { authorization: 'Bearer t' },
  })
  assert.equal(seen[0][1].get('x-vercel-protection-bypass'), 's3cret')
  assert.equal(seen[0][1].get('authorization'), 'Bearer t')
})

test('VENEER_SIDECAR_URL wins, and with no bypass secret the fetch is the plain one', () => {
  const settings = sidecarSettings(
    { VENEER_SIDECAR_URL: 'http://127.0.0.1:4300/api', VERCEL_URL: 'x.vercel.app' },
    fetch,
  )
  assert.equal(settings.sidecarUrl, 'http://127.0.0.1:4300/api')
  assert.equal(settings.fetch, fetch)
})
