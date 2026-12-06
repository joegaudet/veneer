// A unified diff of two texts, for `--dry-run`. The diff of the lines is Myers' O(ND) diff.

interface Line {
  text: string
  /** `false` for a last line with no newline. */
  newline: boolean
}

type Op = { kind: ' ' | '-' | '+'; line: Line; old: number; new: number }

const CONTEXT = 3

function lines(text: string | null): Line[] {
  if (text === null || text === '') return []
  const parts = text.split('\n')
  const newline = parts.at(-1) === ''
  if (newline) parts.pop()
  return parts.map((part, index) => ({ text: part, newline: newline || index < parts.length - 1 }))
}

const same = (a: Line, b: Line) => a.text === b.text && a.newline === b.newline

/** The shortest list of operations that changes `a` to `b` (Myers 1986). */
function operations(a: Line[], b: Line[]): Op[] {
  const max = a.length + b.length
  const offset = max + 1
  const v = new Array<number>(2 * max + 3).fill(0)
  const trace: number[][] = []
  outer: for (let d = 0; d <= max; d += 1) {
    trace.push([...v])
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && v[offset + k - 1]! < v[offset + k + 1]!)
          ? v[offset + k + 1]!
          : v[offset + k - 1]! + 1
      let y = x - k
      while (x < a.length && y < b.length && same(a[x]!, b[y]!)) {
        x += 1
        y += 1
      }
      v[offset + k] = x
      if (x >= a.length && y >= b.length) break outer
    }
  }
  const ops: Op[] = []
  let x = a.length
  let y = b.length
  for (let d = trace.length - 1; d >= 0; d -= 1) {
    const vd = trace[d]!
    const k = x - y
    const previousK =
      k === -d || (k !== d && vd[offset + k - 1]! < vd[offset + k + 1]!) ? k + 1 : k - 1
    const previousX = vd[offset + previousK]!
    const previousY = previousX - previousK
    while (x > previousX && y > previousY) {
      x -= 1
      y -= 1
      ops.push({ kind: ' ', line: a[x]!, old: x, new: y })
    }
    if (d > 0) {
      if (x === previousX) {
        y -= 1
        ops.push({ kind: '+', line: b[y]!, old: x, new: y })
      } else {
        x -= 1
        ops.push({ kind: '-', line: a[x]!, old: x, new: y })
      }
    }
  }
  return ops.reverse()
}

/**
 * The unified diff of a file, with `a/` and `b/` before the path. `null` is a file that is not
 * there: a new file, or a removed file. Gives "" when the texts are the same.
 */
export function unifiedDiff(path: string, before: string | null, after: string | null): string {
  if (before === after) return ''
  const ops = operations(lines(before), lines(after))
  const changed = ops.flatMap((op, index) => (op.kind === ' ' ? [] : [index]))
  if (changed.length === 0) return ''
  let out = `--- ${before === null ? '/dev/null' : `a/${path}`}\n`
  out += `+++ ${after === null ? '/dev/null' : `b/${path}`}\n`
  let index = 0
  while (index < changed.length) {
    let last = index
    while (last + 1 < changed.length && changed[last + 1]! - changed[last]! <= 2 * CONTEXT)
      last += 1
    const from = Math.max(0, changed[index]! - CONTEXT)
    const to = Math.min(ops.length, changed[last]! + CONTEXT + 1)
    const hunk = ops.slice(from, to)
    const oldCount = hunk.filter(op => op.kind !== '+').length
    const newCount = hunk.filter(op => op.kind !== '-').length
    const oldStart = oldCount === 0 ? hunk[0]!.old : hunk[0]!.old + 1
    const newStart = newCount === 0 ? hunk[0]!.new : hunk[0]!.new + 1
    out += `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@\n`
    for (const op of hunk) {
      out += `${op.kind}${op.line.text}\n`
      if (!op.line.newline) out += '\\ No newline at end of file\n'
    }
    index = last + 1
  }
  return out
}
