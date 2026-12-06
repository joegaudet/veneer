// Text edits of a JSON file (package.json) that keep each other byte: the order, the indent and
// the line ends. `removeProperty` is the reverse of `setProperty`, so `veneer eject` gives back
// the file from before `veneer adopt`.

interface Member {
  key: string
  keyStart: number
  valueStart: number
  valueEnd: number
  value: Value
}

type Value =
  | { kind: 'object'; start: number; end: number; members: Member[] }
  | { kind: 'other'; start: number; end: number }

/** Reads the JSON text and gives each object with the offsets of its members. */
function parse(text: string): Value {
  JSON.parse(text)
  let at = 0
  const space = () => {
    while (at < text.length && /\s/.test(text[at]!)) at += 1
  }
  const string = (): string => {
    const start = at
    at += 1
    while (text[at] !== '"') at += text[at] === '\\' ? 2 : 1
    at += 1
    return JSON.parse(text.slice(start, at)) as string
  }
  const value = (): Value => {
    space()
    const start = at
    const char = text[at]
    if (char === '{') {
      at += 1
      const members: Member[] = []
      space()
      if (text[at] === '}') {
        at += 1
        return { kind: 'object', start, end: at, members }
      }
      for (;;) {
        space()
        const keyStart = at
        const key = string()
        space()
        at += 1 // ":"
        space()
        const valueStart = at
        const inner = value()
        members.push({ key, keyStart, valueStart, valueEnd: inner.end, value: inner })
        space()
        if (text[at] === ',') {
          at += 1
          continue
        }
        at += 1 // "}"
        return { kind: 'object', start, end: at, members }
      }
    }
    if (char === '[') {
      at += 1
      space()
      if (text[at] === ']') {
        at += 1
        return { kind: 'other', start, end: at }
      }
      for (;;) {
        value()
        space()
        const next = text[at]
        at += 1
        if (next === ']') return { kind: 'other', start, end: at }
      }
    }
    if (char === '"') {
      string()
    } else {
      while (at < text.length && /[\w.+-]/.test(text[at]!)) at += 1
    }
    return { kind: 'other', start, end: at }
  }
  return value()
}

function objectAt(root: Value, path: readonly string[]): Value | undefined {
  let node: Value | undefined = root
  for (const key of path) {
    if (node?.kind !== 'object') return undefined
    node = node.members.find(member => member.key === key)?.value
  }
  return node
}

/** The indent of one level: the space before the first member of the root object. */
function indentUnit(text: string, root: Value): string {
  if (root.kind === 'object' && root.members[0]) {
    const before = text.slice(root.start + 1, root.members[0].keyStart)
    return before.slice(before.lastIndexOf('\n') + 1) || '  '
  }
  return '  '
}

function lineEnd(text: string): string {
  return text.includes('\r\n') ? '\r\n' : '\n'
}

/** The text of the line before `offset`, up to the first character that is not a space. */
function indentAt(text: string, offset: number): string {
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1
  return /^[ \t]*/.exec(text.slice(lineStart))![0]
}

/** The space before the member: after "{" or after the "," of the member before it. */
function spaceBefore(text: string, object: Value & { kind: 'object' }, index: number): string {
  const member = object.members[index]!
  const from =
    index === 0 ? object.start + 1 : text.indexOf(',', object.members[index - 1]!.valueEnd) + 1
  return text.slice(from, member.keyStart)
}

export interface SetOptions {
  /** When the object at the path is not there, it goes after this property of its parent. */
  after?: string
}

/**
 * Sets a string property of the object at `path` (keys from the root). A new property goes in the
 * order of the names when the names are in order, else at the end. When the object is not there,
 * a new object goes in its parent.
 */
export function setProperty(
  text: string,
  path: readonly string[],
  key: string,
  value: string,
  options: SetOptions = {},
): string {
  const root = parse(text)
  const target = objectAt(root, path)
  const entry = `${JSON.stringify(key)}: ${JSON.stringify(value)}`
  if (target === undefined) {
    const parentPath = path.slice(0, -1)
    const parent = objectAt(root, parentPath)
    if (parent?.kind !== 'object')
      throw new Error(`${parentPath.join('.') || 'The root'} is not an object.`)
    const unit = indentUnit(text, root)
    const indent =
      indentAt(text, parent.members[0]?.keyStart ?? parent.start) + (parent.members[0] ? '' : unit)
    const eol = lineEnd(text)
    const object = `{${eol}${indent}${unit}${entry}${eol}${indent}}`
    const index = parent.members.findIndex(member => member.key === options.after)
    return insert(
      text,
      parent,
      index === -1 ? parent.members.length : index + 1,
      `${JSON.stringify(path.at(-1))}: ${object}`,
    )
  }
  if (target.kind !== 'object') throw new Error(`${path.join('.')} is not an object.`)
  const existing = target.members.find(member => member.key === key)
  if (existing) {
    return (
      text.slice(0, existing.valueStart) + JSON.stringify(value) + text.slice(existing.valueEnd)
    )
  }
  const keys = target.members.map(member => member.key)
  const sorted = keys.every(
    (name, index) => index === 0 || keys[index - 1]!.localeCompare(name, 'en') <= 0,
  )
  const position = sorted ? keys.findIndex(name => name.localeCompare(key, 'en') > 0) : -1
  return insert(text, target, position === -1 ? keys.length : position, entry)
}

/** Inserts a member at `index` of an object, with the space of the members around it. */
function insert(
  text: string,
  object: Value & { kind: 'object' },
  index: number,
  entry: string,
): string {
  const members = object.members
  if (members.length === 0) {
    const root = parse(text)
    const indent = indentAt(text, object.start)
    const eol = lineEnd(text)
    const inner = `${eol}${indent}${indentUnit(text, root)}${entry}${eol}${indent}`
    return text.slice(0, object.start + 1) + inner + text.slice(object.end - 1)
  }
  if (index < members.length) {
    const space = spaceBefore(text, object, index)
    const at = members[index]!.keyStart - space.length
    return text.slice(0, at) + space + entry + ',' + text.slice(at)
  }
  const last = members.at(-1)!
  const space = spaceBefore(text, object, members.length - 1)
  return text.slice(0, last.valueEnd) + ',' + space + entry + text.slice(last.valueEnd)
}

/** Removes a property of the object at `path`. The reverse of `setProperty` for a new property. */
export function removeProperty(text: string, path: readonly string[], key: string): string {
  const object = objectAt(parse(text), path)
  if (object?.kind !== 'object') return text
  const members = object.members
  const index = members.findIndex(member => member.key === key)
  if (index === -1) return text
  if (members.length === 1) return text.slice(0, object.start + 1) + text.slice(object.end - 1)
  if (index < members.length - 1) {
    const space = spaceBefore(text, object, index)
    const start = members[index]!.keyStart - space.length
    const end = text.indexOf(',', members[index]!.valueEnd) + 1
    return text.slice(0, start) + text.slice(end)
  }
  return text.slice(0, members[index - 1]!.valueEnd) + text.slice(members[index]!.valueEnd)
}

/** The keys of the object at `path`, or `undefined` when no object is there. */
export function keysAt(text: string, path: readonly string[]): string[] | undefined {
  const object = objectAt(parse(text), path)
  return object?.kind === 'object' ? object.members.map(member => member.key) : undefined
}
