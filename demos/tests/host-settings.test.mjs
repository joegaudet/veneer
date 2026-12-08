import assert from 'node:assert/strict'
import { test } from 'node:test'
import { publicUrl, sidecarSettings } from '../host/settings.mjs'

test('behind the proxy of Vercel, the URL of the request has the scheme of the browser', () => {
  const request = {
    url: '/fn/2?x=1',
    headers: { host: 'veneer.example', 'x-forwarded-proto': 'https' },
  }
  assert.equal(publicUrl(request), 'https://veneer.example/fn/2?x=1')
  // No proxy (serve.mjs): the URL stays a path, so the server of Node gives it its scheme.
  assert.equal(publicUrl({ url: '/fn/2', headers: { host: '127.0.0.1:4300' } }), '/fn/2')
  assert.equal(
    publicUrl({ url: '/fn/2', headers: { host: 'a', 'x-forwarded-proto': 'http' } }),
    '/fn/2',
  )
})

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
