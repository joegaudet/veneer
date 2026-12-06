import { describe, expect, it } from 'vitest'
import { removeProperty, setProperty } from '../src/json'

const pkg = `{
  "name": "app",
  "scripts": {
    "build": "vite build",
    "test": "vite build && ember test"
  },
  "dependencies": {
    "ember-source": "~7.4.0"
  },
  "devDependencies": {
    "@ember/test-helpers": "^5.0.0",
    "@embroider/vite": "^1.0.0",
    "vite": "^7.0.0"
  }
}
`

describe('setProperty', () => {
  it('adds a dependency in the order of the names, and keeps the other text', () => {
    const result = setProperty(pkg, ['devDependencies'], '@veneer-ts/compiler', '^0.0.0')
    expect(result).toBe(
      pkg.replace(
        '"@embroider/vite": "^1.0.0",\n',
        '"@embroider/vite": "^1.0.0",\n    "@veneer-ts/compiler": "^0.0.0",\n',
      ),
    )
    expect(JSON.parse(result).devDependencies['@veneer-ts/compiler']).toBe('^0.0.0')
  })

  it('adds a property after the last one', () => {
    const result = setProperty(pkg, ['scripts'], 'test:veneer', 'node --test')
    expect(result).toContain(
      '"test": "vite build && ember test",\n    "test:veneer": "node --test"\n  },',
    )
  })

  it('adds a property at the end of an object that is not in order', () => {
    const result = setProperty('{\n  "b": 1,\n  "a": 2\n}\n', [], 'c', 'x')
    expect(result).toBe('{\n  "b": 1,\n  "a": 2,\n  "c": "x"\n}\n')
  })

  it('changes the value of a property that is there', () => {
    const result = setProperty(pkg, ['dependencies'], 'ember-source', 'npm:x@1.0.0')
    expect(result).toBe(pkg.replace('"~7.4.0"', '"npm:x@1.0.0"'))
  })

  it('adds an object that is not there, after a given property', () => {
    const text = '{\n  "name": "app",\n  "dependencies": {\n    "a": "1"\n  },\n  "x": 1\n}\n'
    const result = setProperty(text, ['devDependencies'], 'b', '2', { after: 'dependencies' })
    expect(result).toBe(
      '{\n  "name": "app",\n  "dependencies": {\n    "a": "1"\n  },\n  "devDependencies": {\n    "b": "2"\n  },\n  "x": 1\n}\n',
    )
  })

  it('adds a property to an empty object', () => {
    expect(setProperty('{\n  "scripts": {}\n}\n', ['scripts'], 'a', 'b')).toBe(
      '{\n  "scripts": {\n    "a": "b"\n  }\n}\n',
    )
  })

  it('uses the indent of the file: tabs and four spaces', () => {
    expect(setProperty('{\n\t"a": {\n\t\t"b": "1"\n\t}\n}\n', ['a'], 'c', '2')).toBe(
      '{\n\t"a": {\n\t\t"b": "1",\n\t\t"c": "2"\n\t}\n}\n',
    )
    expect(setProperty('{\n    "a": "1"\n}\n', ['b'], 'c', '2')).toBe(
      '{\n    "a": "1",\n    "b": {\n        "c": "2"\n    }\n}\n',
    )
  })

  it('stops for a value at the path that is not an object', () => {
    expect(() => setProperty('{"a": 1}', ['a'], 'b', 'c')).toThrow(/not an object/)
  })
})

describe('removeProperty', () => {
  const adds: [string, string[], string][] = [
    ['devDependencies', ['devDependencies'], '@veneer-ts/compiler'],
    ['scripts', ['scripts'], 'test:veneer'],
    ['devDependencies', ['devDependencies'], '@aaa/first'],
    ['devDependencies', ['devDependencies'], 'zzz-last'],
    ['a new object', ['peerDependencies'], 'x'],
  ]

  it.each(adds)('gives back the text before setProperty (%s %j %s)', (_name, path, key) => {
    const added = setProperty(pkg, path, key, '1', { after: 'devDependencies' })
    let removed = removeProperty(added, path, key)
    if (path[0] === 'peerDependencies') removed = removeProperty(removed, [], 'peerDependencies')
    expect(removed).toBe(pkg)
  })

  it('removes the only property of an object', () => {
    expect(removeProperty('{\n  "a": {\n    "b": 1\n  }\n}\n', ['a'], 'b')).toBe(
      '{\n  "a": {}\n}\n',
    )
  })

  it('changes nothing for a property that is not there', () => {
    expect(removeProperty(pkg, ['devDependencies'], 'nope')).toBe(pkg)
    expect(removeProperty(pkg, ['nope'], 'x')).toBe(pkg)
  })
})
