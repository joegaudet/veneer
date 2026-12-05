import { describe, expect, it } from 'vitest'
import { stateScript } from '@veneer-ts/ssr'

describe('stateScript', () => {
  it('writes the state as JSON in a script tag that the veneer service reads', () => {
    expect(stateScript({ url: '/', props: { n: 1 } })).toBe(
      '<script type="application/json" id="veneer-state">{"url":"/","props":{"n":1}}</script>',
    )
  })

  it('escapes the characters that can end the tag or the script', () => {
    const tag = stateScript({ url: '/', props: { text: '</script><b>&\u2028' } })
    expect(tag).not.toContain('</script><b>')
    expect(tag).toContain('\\u003c/script\\u003e\\u003cb\\u003e\\u0026\\u2028')
    const json = tag.slice(tag.indexOf('>') + 1, tag.lastIndexOf('<'))
    expect(JSON.parse(json).props.text).toBe('</script><b>&\u2028')
  })
})
