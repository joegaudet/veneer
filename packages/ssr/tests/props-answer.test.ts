import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PROPS_MEDIA_TYPE, propsAnswer, wantsProps, type VeneerState } from '@veneer-ts/ssr'
import * as fetchEntry from '@veneer-ts/ssr/fetch'

interface Fixture {
  mediaType: string
  headers: Record<string, string>
  accept: { accept?: string; props: boolean }[]
  answers: { name: string; state: VeneerState; status: number; body: string }[]
}

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/props-answers.json', import.meta.url), 'utf8'),
) as Fixture

describe('the props-only answer', () => {
  it('has the media type of the fixture', () => {
    expect(PROPS_MEDIA_TYPE).toBe(fixture.mediaType)
  })

  it.each(fixture.accept)('wantsProps($accept) is $props', ({ accept, props }) => {
    expect(wantsProps(accept)).toBe(props)
  })

  it.each(fixture.answers)('answers $name', ({ state, status, body }) => {
    expect(propsAnswer(state, status)).toEqual({ status, headers: fixture.headers, body })
  })

  it('gives the status 200 by default', () => {
    expect(propsAnswer({ url: '/', props: {} }).status).toBe(200)
  })

  it('is in the fetch entry too', () => {
    expect(fetchEntry.propsAnswer).toBe(propsAnswer)
    expect(fetchEntry.wantsProps).toBe(wantsProps)
  })
})
