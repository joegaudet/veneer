import { describe, expect, it } from 'vitest'
import { DEFAULT_FORWARD_HEADERS, forwardedHeaders } from '@veneer-ts/ssr'

describe('forwardedHeaders', () => {
  it('forwards accept-language only, as Rails and Django do', () => {
    expect(DEFAULT_FORWARD_HEADERS).toEqual(['accept-language'])
    const headers = {
      'accept-language': 'fr-CA',
      cookie: 'session=secret',
      authorization: 'Bearer x',
      host: 'example.com',
    }
    expect(forwardedHeaders(headers)).toEqual({ 'accept-language': 'fr-CA' })
  })

  it('reads the Web Headers of a Fetch request', () => {
    const headers = new Headers({ 'Accept-Language': 'de', Cookie: 'a=b' })
    expect(forwardedHeaders(headers)).toEqual({ 'accept-language': 'de' })
  })

  it('forwards the headers of the list, with each name in lower case', () => {
    const headers = { 'Accept-Language': 'fr', 'X-Request-Id': 'abc' }
    expect(forwardedHeaders(headers, ['X-Request-Id', 'accept-language'])).toEqual({
      'x-request-id': 'abc',
      'accept-language': 'fr',
    })
    expect(forwardedHeaders(new Headers(headers), ['X-REQUEST-ID'])).toEqual({
      'x-request-id': 'abc',
    })
  })

  it('does not forward a header that the request does not have', () => {
    expect(forwardedHeaders({})).toEqual({})
    expect(forwardedHeaders({ 'accept-language': undefined })).toEqual({})
    expect(forwardedHeaders(new Headers())).toEqual({})
  })

  it('joins the values of a header that the request has more than one time', () => {
    expect(forwardedHeaders({ 'x-tag': ['a', 'b'] }, ['x-tag'])).toEqual({ 'x-tag': 'a, b' })
  })

  it('reads a plain object that has a header with the name "get"', () => {
    expect(forwardedHeaders({ get: 'yes' }, ['get'])).toEqual({ get: 'yes' })
  })
})
