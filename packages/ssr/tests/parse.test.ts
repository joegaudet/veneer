import { describe, expect, it } from 'vitest'
import { parseRenderRequest, RenderRequestError } from '@veneer-ts/ssr'

// The host (Rails, Django or Node) sends each render request to the sidecar as JSON.
// parseRenderRequest is the trust boundary: the renderer reads only what it returns.
describe('parseRenderRequest', () => {
  it('returns the url, the headers and the props of a valid request', () => {
    const request = parseRenderRequest({
      url: '/posts/1?tab=comments',
      headers: { 'accept-language': 'en' },
      props: { post: { id: 1, title: 'Hello' } },
    })
    expect(request).toEqual({
      url: '/posts/1?tab=comments',
      headers: { 'accept-language': 'en' },
      props: { post: { id: 1, title: 'Hello' } },
    })
  })

  it('gives empty headers and props when the host sends none', () => {
    expect(parseRenderRequest({ url: '/' })).toEqual({ url: '/', headers: {}, props: {} })
  })

  it('writes each header name in lower case', () => {
    const request = parseRenderRequest({ url: '/', headers: { 'Accept-Language': 'fr' } })
    expect(request.headers).toEqual({ 'accept-language': 'fr' })
  })

  it('refuses a value that is not an object', () => {
    for (const value of [null, undefined, 'x', 1, []])
      expect(() => parseRenderRequest(value)).toThrow(RenderRequestError)
  })

  it('refuses a url that is not a path on this site', () => {
    for (const url of ['posts/1', '//evil.example/x', 'https://evil.example/', '/a b', '/a\nb', ''])
      expect(() => parseRenderRequest({ url }), url).toThrow(/url/)
  })

  it('refuses a missing url', () => {
    expect(() => parseRenderRequest({ props: {} })).toThrow(/url/)
  })

  it('refuses a header value that is not a string', () => {
    expect(() => parseRenderRequest({ url: '/', headers: { cookie: 1 } })).toThrow(/headers/)
  })

  it('refuses props that are not a plain object', () => {
    for (const props of [[], 'x', 1, null])
      expect(() => parseRenderRequest({ url: '/', props }), String(props)).toThrow(/props/)
  })

  it('refuses a key that the contract does not have, so a host bug shows at once', () => {
    expect(() => parseRenderRequest({ url: '/', body: 'x' })).toThrow(/body/)
  })
})
