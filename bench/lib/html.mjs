// The HTML check of the harness: before it measures, the harness gets each page from each
// variant, and stops when the variants do not give the same HTML. So the variants do the same
// work.
//
// The check compares the part of the document that Ember renders, and the data that each
// variant puts in the page for the browser. The document shell is static text of each variant
// (dist/index.html of ember-cli, or `pageHtml()` of @veneer-ts/ssr): the check does not compare
// it, and the report gives the size of each full answer.
//
// The normalisations (README.md, "The HTML check"):
// 1. FastBoot: the part between the boundary markers `<script type="x/boundary"
//    id="fastboot-body-start"></script>` and `...id="fastboot-body-end"></script>`. The markers
//    and the shell go.
// 2. FastBoot: each shoebox tag (`<script type="fastboot/shoebox" id="shoebox-KEY">JSON</script>`)
//    goes. Its JSON is the data of the page: `{ KEY: value }`.
// 3. Veneer: the part between `<body>` and `</body>`. The state script
//    (`<script type="application/json" id="veneer-state">JSON</script>`) goes. The `props` of
//    its JSON are the data of the page.
// 4. React: the part in `<div id="root">`. The data script
//    (`<script type="application/json" id="react-data">JSON</script>`) is after the root: its JSON
//    is the data of the page. React writes `<!-- -->` between two text parts side by side, so
//    that hydrateRoot can split them again; Ember writes no marker there. Each `<!-- -->` goes.
//    React writes the attribute `dateTime` with a capital T. HTML attribute names have no letter
//    case (https://html.spec.whatwg.org/multipage/syntax.html#attributes-2), so it becomes
//    `datetime`, as Ember writes it.
// 5. Each run of white space between two tags goes, and each other run of white space becomes
//    one space. The report also tells if the bodies are the same before this step.
import { isDeepStrictEqual } from 'node:util'

const BODY_START = '<script type="x/boundary" id="fastboot-body-start"></script>'
const BODY_END = '<script type="x/boundary" id="fastboot-body-end"></script>'
const SHOEBOX = /<script type="fastboot\/shoebox" id="shoebox-([^"]+)">([\s\S]*?)<\/script>/g
const STATE = /<script type="application\/json" id="veneer-state">([\s\S]*?)<\/script>/
const REACT_ROOT = '<div id="root">'
const REACT_DATA = /<script type="application\/json" id="react-data">([\s\S]*?)<\/script>/
const REACT_TEXT_MARKER = /<!-- -->/g

function between(html, start, end, what) {
  const from = html.indexOf(start)
  const to = html.lastIndexOf(end)
  if (from === -1 || to === -1 || to < from) throw new Error(`the answer has no ${what}`)
  return html.slice(from + start.length, to)
}

/** The part that Ember renders, and the data of the page, of a FastBoot document. */
export function fastbootParts(html) {
  const inner = between(html, BODY_START, BODY_END, 'FastBoot boundary markers')
  const data = {}
  const body = inner.replace(SHOEBOX, (_, key, json) => {
    data[key] = JSON.parse(json)
    return ''
  })
  return { body, data }
}

/** The part that Ember renders, and the data of the page, of a Veneer document. */
export function veneerParts(html) {
  const inner = between(html, '<body>', '</body>', '<body> element')
  const match = STATE.exec(inner)
  if (!match) throw new Error('the answer has no Veneer state script')
  return { body: inner.replace(STATE, ''), data: JSON.parse(match[1]).props }
}

/** The part that React renders, and the data of the page, of a React document. */
export function reactParts(html) {
  const from = html.indexOf(REACT_ROOT)
  const data = REACT_DATA.exec(html)
  if (from === -1) throw new Error('the answer has no React root (<div id="root">)')
  if (!data) throw new Error('the answer has no React data script')
  // The root ends where the data script starts: </div> and then the script.
  const to = html.lastIndexOf('</div>', data.index)
  return {
    body: html
      .slice(from + REACT_ROOT.length, to)
      .replace(REACT_TEXT_MARKER, '')
      .replace(/ dateTime="/g, ' datetime="'),
    data: JSON.parse(data[1]),
  }
}

/** Step 5 of the normalisations: white space only. */
export function normalizeWhitespace(html) {
  return html.replace(/>\s+</g, '><').replace(/\s+/g, ' ').trim()
}

/** The text around the first difference of two strings, for the error message. */
function firstDifference(a, b) {
  let index = 0
  while (index < a.length && a[index] === b[index]) index++
  const around = text => JSON.stringify(text.slice(Math.max(0, index - 80), index + 80))
  return `at character ${index}:\n  ${around(a)}\n  ${around(b)}`
}

/**
 * Compares the answers of each variant for one page. `answers` is `{ variant: html }`, and the
 * first variant is the reference. Returns the facts for the report, or throws on a difference.
 */
export function compareAnswers(page, answers) {
  const entries = Object.entries(answers).map(([variant, html]) => {
    const parts =
      variant === 'fastboot'
        ? fastbootParts(html)
        : variant === 'react'
          ? reactParts(html)
          : veneerParts(html)
    return { variant, bytes: Buffer.byteLength(html), ...parts }
  })
  const [reference, ...others] = entries
  const facts = {
    page,
    renderedBytes: Buffer.byteLength(reference.body),
    sameBytesBeforeWhitespace: true,
    answerBytes: Object.fromEntries(entries.map(entry => [entry.variant, entry.bytes])),
  }
  for (const other of others) {
    const a = normalizeWhitespace(reference.body)
    const b = normalizeWhitespace(other.body)
    if (a !== b)
      throw new Error(
        `${page}: ${other.variant} renders different HTML than ${reference.variant} ${firstDifference(a, b)}`,
      )
    if (!isDeepStrictEqual(reference.data, other.data))
      throw new Error(
        `${page}: ${other.variant} puts different data in the page than ${reference.variant}: ` +
          `${JSON.stringify(other.data).slice(0, 200)} and ${JSON.stringify(reference.data).slice(0, 200)}`,
      )
    if (reference.body !== other.body) facts.sameBytesBeforeWhitespace = false
  }
  return facts
}
