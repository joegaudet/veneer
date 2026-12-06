// The rewrite of @veneer-ts/compiler, and a map from each offset of the rewrite back to the
// source, for the tools (Glint, Prettier, ember-template-lint).
//
// The compiler gives a source map v3 (`transformModule(...).map`, see
// packages/compiler/src/source-map.ts). It does not give the edits. This module
// reads the edits back from the map: each segment of a line is either text that does not change
// (the same text in the rewrite and in the source) or the text of one edit.
//
// `decode` of @jridgewell/sourcemap-codec gives, for each line of the rewrite, the segments
// `[generatedColumn, sourceIndex, sourceLine, sourceColumn]`
// (node_modules/@jridgewell/sourcemap-codec/types/sourcemap-codec.d.mts).

import { decode } from '@jridgewell/sourcemap-codec'
import { transformModule, rewriteLiterals, LiteralError } from '../../../packages/compiler/dist/index.js'

export { transformModule, rewriteLiterals, LiteralError }

function lineStarts(text) {
  const starts = [0]
  for (let i = 0; i < text.length; i += 1) if (text[i] === '\n') starts.push(i + 1)
  return starts
}

function lineEnd(text, starts, line) {
  const next = starts[line + 1]
  return next === undefined ? text.length : next - 1
}

/**
 * The segments of the rewrite, in order. Each segment is
 * `{ g, gLength, s, sLength, same }`: `g` is an offset in the rewrite, `s` an offset in the source.
 * `same` is true when the two texts are the same. A segment with `sLength === 0` is text that the
 * rewrite adds (an import, a static block).
 */
export function segments(source, code, map) {
  const sourceStarts = lineStarts(source)
  const codeStarts = lineStarts(code)
  const lines = decode(map.mappings)
  const result = []
  for (let line = 0; line < codeStarts.length; line += 1) {
    const marks = (lines[line] ?? []).filter(mark => mark.length >= 4)
    const end = lineEnd(code, codeStarts, line)
    for (let i = 0; i < marks.length; i += 1) {
      const [column, , sourceLine, sourceColumn] = marks[i]
      const next = marks[i + 1]
      const g = codeStarts[line] + column
      const gEnd = next ? codeStarts[line] + next[0] : end
      const s = sourceStarts[sourceLine] + sourceColumn
      const sEnd = next
        ? sourceStarts[next[2]] + next[3]
        : lineEnd(source, sourceStarts, sourceLine)
      const generated = code.slice(g, gEnd)
      const original = source.slice(s, sEnd)
      if (generated === original) {
        result.push({ g, gLength: gEnd - g, s, sLength: sEnd - s, same: true })
      } else if (original.startsWith(generated)) {
        // Kept text, then text that an edit removes (for example a comma).
        result.push({ g, gLength: gEnd - g, s, sLength: gEnd - g, same: true })
        result.push({ g: gEnd, gLength: 0, s: s + (gEnd - g), sLength: sEnd - s - (gEnd - g), same: false })
      } else {
        result.push({ g, gLength: gEnd - g, s, sLength: sEnd - s, same: false })
      }
    }
    // The newline at the end of the line: the rewrite keeps each newline.
    if (line + 1 < codeStarts.length) {
      result.push({ g: end, gLength: 1, s: sourceStarts[line + 1] - 1, sLength: 1, same: true })
    }
  }
  return result
}

/** Functions that move an offset of the rewrite to the source, and back. */
export function mapper(source, code, map) {
  const list = segments(source, code, map)
  const find = (offset, key, length) => {
    let low = 0
    let high = list.length - 1
    while (low <= high) {
      const mid = (low + high) >> 1
      const seg = list[mid]
      if (offset < seg[key]) high = mid - 1
      else if (offset >= seg[key] + Math.max(seg[length], 1)) low = mid + 1
      else return seg
    }
    return undefined
  }
  return {
    segments: list,
    /** The source offset of the start of a range that starts at `offset` in the rewrite. */
    toSourceStart(offset) {
      if (offset >= code.length) return source.length
      const seg = find(offset, 'g', 'gLength')
      if (!seg) return undefined
      return seg.same ? seg.s + (offset - seg.g) : seg.s
    },
    /** The source offset of the end of a range that ends at `offset` in the rewrite. */
    toSourceEnd(offset) {
      if (offset <= 0) return 0
      const seg = find(offset - 1, 'g', 'gLength')
      if (!seg) return undefined
      return seg.same ? seg.s + (offset - seg.g) : seg.s + seg.sLength
    },
    /** True when the range [start, end) of the rewrite is text that does not change. */
    isSame(start, end) {
      const seg = find(start, 'g', 'gLength')
      return !!seg && seg.same && end <= seg.g + seg.gLength
    },
    /** The rewrite offset of a source offset (the start of the segment for a changed text). */
    toGenerated(offset) {
      const seg = find(offset, 's', 'sLength')
      if (!seg) return undefined
      return seg.same ? seg.g + (offset - seg.s) : seg.g
    },
  }
}

/**
 * Rewrites a module (or a .hbs template) and gives the map. Returns `null` when the rewrite does
 * not change the text. A `LiteralError` goes to the caller.
 */
export function rewrite(source, filename) {
  const result = transformModule(source, filename)
  if (!result.changed) return null
  return { code: result.code, map: result.map, literals: result.literals, ...mapper(source, result.code, result.map) }
}
