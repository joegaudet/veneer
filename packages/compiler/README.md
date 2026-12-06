# @veneer-ts/compiler

Array literals, object literals and template strings in Ember templates, for
[Veneer](https://joegaudet.com/veneer/). The compiler changes each literal to a call of a stock
Ember helper, `(array)`, `(hash)` or `(concat)`, before Ember compiles the template. The app runs
on stock `ember-source`.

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

## Template strings

A template string in a mustache becomes a call of the stock `concat` helper.

```hbs
<h1>{{`Hello ${@name}!`}}</h1>
{{! Ember gets: }}
<h1>{{concat "Hello " @name "!"}}</h1>

<Badge @label={{`${@count} items`}} />
{{! Ember gets: }}
<Badge @label={{concat @count " items"}} />

{{my-helper [`#${@id}`] label=`${(t "greeting")}, ${@name}`}}
{{! Ember gets: }}
{{my-helper (array (concat "#" @id)) label=(concat (t "greeting") ", " @name)}}
```

- A template string can be in each place of a mustache where a value can be. A template string
  that is the full mustache becomes the `concat` call itself. In a different place, it becomes a
  sub-expression: `(concat ...)`.
- `${}` holds one value: a path, a string, a number, `true`, `false`, `null`, `undefined`, a
  sub-expression, an array or object literal, or a different template string. Put a helper call
  in parentheses: `${(t "greeting")}`. An empty `${}` is an error.
- Each text part becomes a Glimmer string, and each `${value}` becomes the value. Two values with
  no text between them become two arguments: `` `${a}${b}` `` becomes `concat a b`.
- A template string with no `${}` becomes a Glimmer string, with no helper: `` `abc` `` becomes
  `"abc"`. An empty template string becomes `""`.
- Escapes: `` \` `` is a backtick, `\$` is a dollar sign (thus `\${` is the text `${`) and `\\` is a
  backslash. A backslash before a different character is an error. For example, `\n` is not a
  newline: write the newline in the text.
- A `"` in the text becomes `\"` in the Glimmer string. The Handlebars lexer of ember-source
  7.4.2 reads a string with `/"(\\["]|[^"])*"/` and changes only `\"` to `"` (`performAction` in
  `node_modules/ember-source/dist/dev/packages/shared-chunks/compiler-BHFFl-fv.js`). Thus the
  other backslashes stay as they are, and the Glimmer string has the same text as the template
  string. A test parses each result with the Glimmer parser and compares the text.
- A text part cannot end in a backslash, for example `` `C:\\${dir}` ``. The lexer reads a backslash
  before the closing quote of a string as an escape when a quote comes later in the template. No
  Glimmer string can end in a backslash safely, so the rewrite stops with an error.
- A newline in the text stays a newline in the Glimmer string, so the line numbers do not change.
  A CR LF line end stays CR LF. (A JavaScript template literal changes it to LF.)
- `concat` gives an empty string for `null` and `undefined`. A JavaScript template literal gives
  `"null"` and `"undefined"`.
- The rewrite adds quotes. Thus a `"` string before a template string in the same template must
  have a closing quote, and must not end in `\"` (as `"C:\"` does). Else the rewrite stops with an
  error.
- Text, HTML, strings and comments do not change: a backtick there is not a template string.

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

ember-source 7.4.2 does not have `concat` as a keyword in strict mode (`keywordNames` in the
same file has `array` and `hash`, but not `concat`). Thus the transform adds
`import { concat } from '@ember/helper';` to each .gjs and .gts module with a template string
that has a `${}`, with or without `importHelpers`. It does not add the import when the module
imports `concat` from `@ember/helper` already. A .hbs template needs no import: `concat` is a
global helper in loose mode. `rewriteLiterals` gives template text only, so it adds no import:
in strict mode, put `concat` in the scope of the template.

A local name `array`, `hash` or `concat` hides the keyword or the import. The transform stops
with an error when a module imports or declares a different `array`, `hash` or `concat`, or when a
template has a block param with one of these names. Rename the local name or the block param.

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
(`?import`) has no effect. `veneerLiterals({ importHelpers: true })` adds the imports of `array`
and `hash` too.

## The API

- `rewriteLiterals(template)` gives the template text with `(array)`, `(hash)` and `(concat)` in
  place of each literal and each template string.
- `transformModule(source, filename, options?)` gives `{ code, changed, map, literals }`. In a
  .gjs or .gts module, only the text in each `<template>` changes: `content-tag` finds the
  templates. A .hbs module is all template text. A module of a different kind does not change.
  `literals` has the kind (`'array'`, `'hash'` or `'template'`), the line and the column of each
  outer literal.
- `LiteralError` is a `SyntaxError` with `reason`, `line`, `column` and `filename`.

## The rollback codemod

The codemod is the way back to stock Ember. It writes `(array)`, `(hash)` and `(concat)` in place
of each literal and each template string. A .gjs or .gts file with a template string gets the
`concat` import.

```bash
npx veneer-literals check app
npx veneer-literals rollback app
npx veneer-literals check app
```

- `rollback <file or folder...>` changes the files in place and shows each file that it
  changes. A bad literal shows as `file:line:column: reason`. The other files still change, and
  the exit code is 1.
- `check <file or folder...>` changes no file. It shows each file that has a literal or a
  template string, as `file:line:column: N literals`, with the place of the first one. The exit
  code is 1 when a file has a literal or a bad literal. Use it in CI after the rollback.
- In a folder, the commands read each .gjs, .gts and .hbs file. They skip `node_modules` and
  `dist`.
- `--import-helpers` adds the imports of `array` and `hash` too, for an Ember that does not have
  these keywords.
- A bad command line, or a path that does not exist, gives exit code 2.

After the rollback, remove `veneerLiterals()` from the Vite config and remove this package.

## Known gaps

- Glint, Prettier, ember-template-lint and the editors do not know the literal syntax or the
  template strings yet. They show errors for a literal. The plan gives each tool the same rewrite
  before the literals ship.
- The syntax can change: Veneer follows upstream when upstream decides. The Handlebars parser in
  ember-source 7.4.2 has tokens for array literals (`OPEN_ARRAY`) and a hash literal
  (`(key=value)`), but Glimmer does not use them yet.
- The check for a local `array`, `hash` or `concat` reads the imports, and the declarations at
  the start of a line. It is not a JavaScript parser, so it does not find a name from destructuring
  (`const { hash } = x`) or a function parameter.
- The check for a block param does not know the scope of a block. It stops for each block param
  `array`, `hash` or `concat` in a template that needs that helper.
- A template string with no closing backtick reads to the end of the template, as a JavaScript
  template literal does. The error shows the place of the opening backtick.
- The source map has no segment inside a word. A column inside a long word points at the start
  of the word.

## License

MIT. See [LICENSE](https://github.com/joegaudet/veneer/blob/main/LICENSE).
