import { describe, expect, it } from 'vitest'
import { parseRenderRequest } from '@veneer-ts/ssr'
import { renderRequest } from '@veneer-ts/test-support'

describe('renderRequest', () => {
  it('makes a request that the trust boundary accepts', () => {
    expect(parseRenderRequest(renderRequest())).toEqual({ url: '/', headers: {}, props: {} })
  })

  it('keeps the parts that a test gives', () => {
    const request = renderRequest({ url: '/posts/1', props: { id: 1 } })
    expect(parseRenderRequest(request)).toEqual({ url: '/posts/1', headers: {}, props: { id: 1 } })
  })
})
