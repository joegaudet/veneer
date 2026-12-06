/**
 * A difference between the source of a file before `veneer adopt` and the Veneer build of the
 * file after it: at `offset` of the source, the text `remove` becomes `insert`.
 */
export interface Change {
  offset: number
  remove: string
  insert: string
}

/** Applies the changes to the text. Throws when the text at a change is not `remove`. */
export function applyChanges(text: string, changes: readonly Change[]): string {
  let result = ''
  let at = 0
  for (const change of [...changes].sort((a, b) => a.offset - b.offset)) {
    if (
      change.offset < at ||
      text.slice(change.offset, change.offset + change.remove.length) !== change.remove
    ) {
      throw new Error(
        `The text at offset ${change.offset} is not ${JSON.stringify(change.remove)}.`,
      )
    }
    result += text.slice(at, change.offset) + change.insert
    at = change.offset + change.remove.length
  }
  return result + text.slice(at)
}

/** A change to a source: the text at [start, end) becomes `text`. */
export interface Edit {
  start: number
  end: number
  text: string
}

/** Applies edits that do not overlap. */
export function applyEdits(text: string, edits: readonly Edit[]): string {
  let result = ''
  let at = 0
  for (const edit of [...edits].sort((a, b) => a.start - b.start)) {
    if (edit.start < at) throw new Error('Two edits overlap.')
    result += text.slice(at, edit.start) + edit.text
    at = edit.end
  }
  return result + text.slice(at)
}
