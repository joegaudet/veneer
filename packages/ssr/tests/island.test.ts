import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  islandMarkup,
  parseIslandRequest,
  RenderRequestError,
  stateScript,
  ISLAND_NAME,
} from '@veneer-ts/ssr'

interface MarkupCase {
  name: string
  props: Record<string, unknown>
  body: string
  markup: string
}

// The Rails gem and the Django package read the same cases: their markup must have the same
// bytes as islandMarkup() for each case.
const cases = JSON.parse(
  readFileSync(new URL('./fixtures/island-markup.json', import.meta.url), 'utf8'),
) as MarkupCase[]

describe('islandMarkup', () => {
  it('writes the markup of the contract', () => {
    expect(
      islandMarkup({ name: 'PostCard', props: { post: { title: 'Hi' } }, body: '<h2>Hi</h2>' }),
    ).toBe(
      '<div data-veneer-island="PostCard">' +
        '<script type="application/json" data-veneer-props>{"post":{"title":"Hi"}}</script>' +
        '<div data-veneer-root><h2>Hi</h2></div></div>',
    )
  })

  it('writes an empty root when the host falls back', () => {
    expect(islandMarkup({ name: 'a.b-c_1', props: {}, body: '' })).toBe(
      '<div data-veneer-island="a.b-c_1">' +
        '<script type="application/json" data-veneer-props>{}</script>' +
        '<div data-veneer-root></div></div>',
    )
  })

  it('escapes the props as stateScript() does, so a prop cannot close the script', () => {
    const props = { html: '</script><b>&\u2028\u2029' }
    const markup = islandMarkup({ name: 'X', props, body: '' })
    const json = /data-veneer-props>(.*)<\/script><div/s.exec(markup)![1]!
    expect(json).toBe('{"html":"\\u003c/script\\u003e\\u003cb\\u003e\\u0026\\u2028\\u2029"}')
    const state = stateScript({ url: '/', props })
    expect(state).toContain(json.slice(1, -1))
    expect(JSON.parse(json)).toEqual(props)
  })

  it('refuses a name that does not match the pattern', () => {
    for (const name of ['', '1abc', 'a b', 'a"b', '<x>', '_a', 'a/b', 'é'])
      expect(() => islandMarkup({ name, props: {}, body: '' }), name).toThrow(TypeError)
    // In JS, RegExp#test makes a string of its argument: ["PostCard"] would pass the pattern.
    for (const name of [['PostCard'], 7, null, undefined])
      expect(() => islandMarkup({ name: name as unknown as string, props: {}, body: '' })).toThrow(
        TypeError,
      )
    expect(ISLAND_NAME.source).toBe('^[A-Za-z][A-Za-z0-9_.-]*$')
  })

  it('refuses props that are not a JSON object', () => {
    for (const props of [[], 'x', 1, null, new Date(0)])
      expect(() =>
        islandMarkup({ name: 'X', props: props as unknown as Record<string, unknown>, body: '' }),
      ).toThrow(/props must be an object/)
  })

  it('gives the bytes of each shared fixture case', () => {
    expect(cases.length).toBeGreaterThan(5)
    for (const { name, props, body, markup } of cases)
      expect(islandMarkup({ name, props, body }), name).toBe(markup)
  })
})

describe('parseIslandRequest', () => {
  it('reads a valid request, with header names in lower case', () => {
    expect(
      parseIslandRequest({
        name: 'PostCard',
        props: { post: { title: 'Hi' } },
        headers: { 'Accept-Language': 'fr' },
      }),
    ).toEqual({
      name: 'PostCard',
      props: { post: { title: 'Hi' } },
      headers: { 'accept-language': 'fr' },
    })
  })

  it('gives empty headers and props when the request has none', () => {
    expect(parseIslandRequest({ name: 'X' })).toEqual({ name: 'X', props: {}, headers: {} })
  })

  it('refuses a request that does not keep the contract, and names the bad field', () => {
    const bad: [unknown, RegExp][] = [
      [[], /an island request must be an object/],
      [null, /an island request must be an object/],
      [{ name: 'X', url: '/' }, /an island request has no key "url"/],
      [{}, /name must match/],
      [{ name: 'no space' }, /name must match/],
      [{ name: 7 }, /name must match/],
      [{ name: ['PostCard'] }, /name must match/],
      [{ name: null }, /name must match/],
      [{ name: 'X', props: [] }, /props must be an object/],
      [{ name: 'X', props: 'x' }, /props must be an object/],
      [{ name: 'X', headers: [] }, /headers must be an object/],
      [{ name: 'X', headers: { a: 1 } }, /headers: the value of "a" must be a string/],
    ]
    for (const [value, message] of bad) {
      expect(() => parseIslandRequest(value)).toThrow(RenderRequestError)
      expect(() => parseIslandRequest(value)).toThrow(message)
    }
  })
})
