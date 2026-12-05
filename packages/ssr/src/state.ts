import type { VeneerState } from './contract'

/** The id of the script tag with the state. The `veneer` service of the app reads this tag. */
export const STATE_ID = 'veneer-state'

const UNSAFE: Record<string, string> = {
  '<': '\\u003c',
  '>': '\\u003e',
  '&': '\\u0026',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
}

/**
 * The state as a `<script type="application/json">` tag for the page. The JSON escapes `<`, `>`
 * and `&`, so a prop with `</script>` cannot end the tag. A Node host puts the tag at the end of
 * the body; the Rails and Django adapters write the same tag.
 */
export function stateScript(state: VeneerState): string {
  const json = JSON.stringify(state).replace(/[<>&\u2028\u2029]/g, char => UNSAFE[char]!)
  return `<script type="application/json" id="${STATE_ID}">${json}</script>`
}
