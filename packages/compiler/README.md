# @veneer-ts/compiler

Array and object literals in Ember templates, for [Veneer](https://joegaudet.com/veneer/). The
compiler changes each literal to a call of a stock Ember helper, `(array)` or `(hash)`, before
Ember compiles the template. The app runs on stock `ember-source`.

> Veneer is not released. Do not use this package in production yet.

## The syntax

```hbs
{{my-helper [1, 2] opts={ a: 1 }}}
{{! Ember gets: }}
{{my-helper (array 1 2) opts=(hash a=1)}}

<TagList @tags={{["a", "b"]}} />
{{! Ember gets: }}
<TagList @tags={{array "a" "b"}} />

{{#each [{ name: "a" }, { name: "b" }] as |item|}}{{item.name}}{{/each}}
{{! Ember gets: }}
{{#each (array (hash name="a") (hash name="b")) as |item|}}{{item.name}}{{/each}}

{{#let { title: @post.title, count: 1 } as |post|}}{{post.title}}{{/let}}
{{! Ember gets: }}
{{#let (hash title=@post.title count=1) as |post|}}{{post.title}}{{/let}}
```

- A literal can be in each place of a mustache where a value can be: a param, a named param, an
  argument of a component, a sub-expression, a block, or a different literal.
- An array item, and the value of an object key, is one value: a path (`@post.title`,
  `this.tags`), a string, a number, `true`, `false`, `null`, `undefined`, a sub-expression or a
  literal. Put a helper call in parentheses: `[(concat "a" b)]`.
- Commas are optional. A space also separates two values, so `[1 2 3]` is `[1, 2, 3]`. One comma
  after the last value is permitted. A comma at the start, or two commas together, is an error.
- A key is a name that Glimmer accepts as a hash key: the characters of a Handlebars ID, but not
  `:`. Examples: `title`, `data-id`, `_private`, `$el`. These are errors: a key in quotes, a
  computed key (`[key]: value`), a spread (`...rest`), a key with no value (`{ title }`), and the
  same key two times in one object.
- A literal that is the full mustache becomes the helper call itself: `{{["a"]}}` becomes
  `{{array "a"}}`.
- `{{{` always opens a triple-stash. For an object as the full mustache, put a space after the
  `{{`: `@post={{ { title: "x" } }}`.
- `}}}` after an object is the end of the object and the end of the mustache:
  `{{foo {a: 1}}}` becomes `{{foo (hash a=1)}}`.
- After `.`, `/` or `@`, a `[` starts an escaped path segment, as in stock Glimmer:
  `{{this.[foo bar]}}` does not change. Stock Glimmer also reads `{{[foo bar]}}` as an escaped
  segment. Veneer reads it as an array, so write `{{this.[foo bar]}}`.
- Text, HTML, attribute text, strings, comments (`{{! }}` and `{{!-- --}}`), escaped mustaches
  (`\{{`) and raw blocks do not change. Whitespace control (`{{~ ~}}`) stays.

The rewrite does not add or remove a newline. Each line of the result is the same line of the
source, so an error from Glimmer and a stack trace show the correct line. The transform also
gives a source map, with a segment for each line, each change and each word.

A literal that cannot become a helper call stops the build with a `LiteralError`. The error has
the file, the `line` and the `column`. Lines and columns start at 1. A column counts UTF-16
code units, as Glimmer and source maps do.

## Strict mode (.gjs and .gts)

In ember-source 7.4.2, `array` and `hash` are keywords in strict mode. The template compiler
imports them for you: see `auto-import-builtins.js` in
`node_modules/ember-source/dist/dev/packages/@ember/template-compiler/lib/plugins/`. Thus the
transform adds no import. In loose mode (.hbs), `array` and `hash` are global helpers.

For an Ember that does not have these keywords, set `importHelpers: true`. The transform then
adds `import { array, hash } from '@ember/helper';` to each .gjs and .gts module that has a
literal. The import has only the helpers that the literals use, and not a helper that the module
imports already. It goes before the first line of code, on the same line, so the line numbers do
not change.

A local name `array` or `hash` hides the keyword. The transform stops with an error when a
module imports or declares a different `array` or `hash`, or when a template has a block param
with one of these names. Rename the local name or the block param.

## Vite

```js
// vite.config.mjs
import { defineConfig } from 'vite'
import { veneerLiterals } from '@veneer-ts/compiler/vite'

export default defineConfig({
  plugins: [
    veneerLiterals(),
    // The Ember plugins of the app.
  ],
})
```

The plugin has `enforce: 'pre'`, so it runs before the plugins that compile the templates. It
changes each module with a name that ends in `.gjs`, `.gts` or `.hbs`. A query after the name
(`?import`) has no effect. `veneerLiterals({ importHelpers: true })` adds the helper imports.

## The API

- `rewriteLiterals(template)` gives the template text with `(array)` and `(hash)` in place of
  each literal.
- `transformModule(source, filename, options?)` gives `{ code, changed, map, literals }`. In a
  .gjs or .gts module, only the text in each `<template>` changes: `content-tag` finds the
  templates. A .hbs module is all template text. A module of a different kind does not change.
  `literals` has the kind, the line and the column of each outer literal.
- `LiteralError` is a `SyntaxError` with `reason`, `line`, `column` and `filename`.

## The rollback codemod

The codemod is the way back to stock Ember. It writes `(array)` and `(hash)` in place of each
literal.

```bash
npx veneer-literals check app
npx veneer-literals rollback app
npx veneer-literals check app
```

- `rollback <file or folder...>` changes the files in place and shows each file that it
  changes. A bad literal shows as `file:line:column: reason`. The other files still change, and
  the exit code is 1.
- `check <file or folder...>` changes no file. It shows each file that has a literal, as
  `file:line:column: N literals`, with the place of the first literal. The exit code is 1 when a
  file has a literal or a bad literal. Use it in CI after the rollback.
- In a folder, the commands read each .gjs, .gts and .hbs file. They skip `node_modules` and
  `dist`.
- `--import-helpers` adds the helper imports, for an Ember that does not have the keywords.
- A bad command line, or a path that does not exist, gives exit code 2.

After the rollback, remove `veneerLiterals()` from the Vite config and remove this package.

## Known gaps

- Glint, Prettier, ember-template-lint and the editors do not know the literal syntax yet. They
  show errors for a literal. The plan gives each tool the same rewrite before the literals ship.
- The syntax can change: Veneer follows upstream when upstream decides. The Handlebars parser in
  ember-source 7.4.2 has tokens for array literals (`OPEN_ARRAY`) and a hash literal
  (`(key=value)`), but Glimmer does not use them yet.
- The check for a local `array` or `hash` reads the imports, and the declarations at the start
  of a line. It is not a JavaScript parser, so it does not find a name from destructuring
  (`const { hash } = x`) or a function parameter.
- The check for a block param does not know the scope of a block. It stops for each block param
  `array` or `hash` in a template that has a literal of that kind.
- The source map has no segment inside a word. A column inside a long word points at the start
  of the word.

## License

MIT. See [LICENSE](https://github.com/joegaudet/veneer/blob/main/LICENSE).
