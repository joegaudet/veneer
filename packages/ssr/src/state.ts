import type { VeneerState } from './contract.js'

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
 * The JSON of `value` for a `<script type="application/json">` tag. It escapes `<`, `>`, `&`,
 * U+2028 and U+2029, so a string with `</script>` cannot end the tag. The state tag and the
 * props of an island use it.
 */
export const scriptJson = (value: unknown): string =>
  JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, char => UNSAFE[char]!)

/**
 * The state as a `<script type="application/json">` tag for the page. The JSON escapes `<`, `>`
 * and `&`, so a prop with `</script>` cannot end the tag. A Node host puts the tag at the end of
 * the body; the Rails and Django adapters write the same tag.
 */
export function stateScript(state: VeneerState): string {
  return `<script type="application/json" id="${STATE_ID}">${scriptJson(state)}</script>`
}

/**
 * The media type of the props-only answer. After a server function asks for a refresh, the
 * client sends GET for the URL of the page with `Accept: application/vnd.veneer.props+json`.
 */
export const PROPS_MEDIA_TYPE = 'application/vnd.veneer.props+json'

/**
 * True when an Accept header asks for the props-only answer: one of the types of the list,
 * without its parameters, is `PROPS_MEDIA_TYPE`, in any case. The fixture
 * `tests/fixtures/props-answers.json` has the cases.
 */
export function wantsProps(accept: string | null | undefined): boolean {
  if (!accept) return false
  return accept
    .split(',')
    .some(type => type.split(';')[0]!.trim().toLowerCase() === PROPS_MEDIA_TYPE)
}

/**
 * The props-only answer: the state of the page as JSON, with no render. The body has the bytes
 * of the text of the state script, so each host can use the JSON writer of its state script.
 */
export function propsAnswer(
  state: VeneerState,
  status = 200,
): { status: number; headers: Record<string, string>; body: string } {
  return {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', vary: 'Accept' },
    body: scriptJson(state),
  }
}
