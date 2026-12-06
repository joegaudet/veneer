# Veneer tooling spike: Glint, Prettier, lint and editors

Date: 2026-12-06. Written in ASD-STE100 Simplified Technical English.

The prototypes are in `spikes/tooling/` of the repo. In this report, that folder is "the spike folder". The prototypes are not part of the product, and the gate does not run them.

To run the tests:

```sh
pnpm build                 # at the root: the spike imports packages/compiler/dist
cd spikes/tooling
./setup.sh                 # npm packages, 2 upstream clones and tm-grammars (--all: all clones)
env -u NODE_PATH node glint/test-cli.mjs                 # Glint CLI (ember-tsc)
env -u NODE_PATH node glint/test-tsserver.mjs --veneer   # Glint in tsserver (the editor path)
env -u NODE_PATH node prettier/test.mjs                  # Prettier
env -u NODE_PATH node lint/test-template-lint.mjs        # ember-template-lint
env -u NODE_PATH node lint/test-eslint.mjs               # ESLint + eslint-plugin-ember
env -u NODE_PATH node editors/tokenize.mjs --veneer      # TextMate grammar (add --all to see each token)
env -u NODE_PATH node editors/regression.mjs             # TextMate: stock syntax does not change
(cd editors/tree-sitter-veneer && env -u NODE_PATH ../ts-probe/node_modules/.bin/tree-sitter generate \
  && env -u NODE_PATH ../ts-probe/node_modules/.bin/tree-sitter test)   # tree-sitter, 51 tests
```

On 2026-12-06, all 8 commands pass (exit code 0), from the spike folder of the repo.

Estimates: S = 3 days or less. M = 1 to 2 weeks. L = more than 2 weeks.

## 1. Summary

| Tool | Newest version for Ember 7.4 and .gjs/.gts | Public hook | Prototype result | Estimate |
|---|---|---|---|---|
| Glint 2 | @glint/ember-tsc 1.14.5, @glint/tsserver-plugin 2.7.18, @glint/template 1.11.2, VS Code typed-ember.glint2-vscode 1.4.2 | None. The prototype wraps the exported class `VirtualGtsCode`. | Works for the CLI and for tsserver. Diagnostics, hover and go-to-definition map back to the source. | M |
| Prettier | prettier 3.10.2, prettier-plugin-ember-template-tag 2.1.8 | Yes. A plugin can replace the `glimmer` parser and printer. | Works. It keeps each Veneer form, its output is idempotent, and the meaning does not change. | S |
| ember-template-lint | 7.9.4 | No parser hook. There is only the Node API `verify`. | Works as a wrapper around `verify`. | S (Node API), M (CLI) |
| ESLint + eslint-plugin-ember | eslint 10.16.0, eslint-plugin-ember 13.11.10, ember-eslint-parser 0.16.1 | Yes. An ESLint processor. | Works. No false parse error, correct positions, and it keeps the safe fixes. | S |
| VS Code TextMate grammar | lifeart.vscode-glimmer-syntax 1.0.53 (repo commit 715c2d7) | Yes. An injection grammar (`injectTo`). | Works with 2 injection grammars. Each form gets the correct scopes. Stock syntax does not change. | S |
| tree-sitter-glimmer | 1.6.0 (repo commit c67a736; npm has 1.4.0) | Yes. Extend the grammar, or send a PR upstream. | Works. A derived grammar parses each form. The 44 upstream tests and 7 new tests pass. | M |
| Ember Language Server | @ember-tooling/ember-language-server 2.30.9 in EmberTooling.vscode-ember 3.0.61 | An addon API (linters, completion, hover, definition). It has no hook to transform templates. | No prototype. | L (do not do) |

Five important findings:

1. Stock Glint stops with an uncaught exception when template text contains `${`. Plain text such as `<p>costs ${x}</p>` also causes the stop, so the problem is not only in Veneer template strings. In tsserver, one such file stops Glint for all files of the project. This is an upstream bug.
2. Some forms give no error in the stock tools, but they give a wrong result. The stock parser reads `{{["a", "b"]}}` and `{{[a b]}}` as an escaped path segment. Stock Prettier changes `{{this.#target}}` to `{{this.[#target]}}` and shows no error. The Veneer compiler does not rewrite `this.[#target]`, so the template then shows nothing.
3. The compiler names each private accessor `__veneer_private_<name>`. Glint renames each template name that starts with `__`, so Glint cannot find the accessor. Also, the accessor is a module `let`, so the lint rule `template-no-let-reference` reports it. Change the compiler (section 7).
4. Each tool needs the same 2 things: the rewrite, and a map from each position in the rewrite back to the source. The prototypes share one module for this (`shared/veneer-map.mjs`). Put this module in `@veneer-ts/compiler`.
5. The Handlebars parser of ember-source 7.4.2 and @glimmer/syntax 0.97.0 already has the upstream forms `[a b]`, `(k=v)` and `.#name`, behind options. No tool uses them (section 10).

## 2. The shared part: the position map

File: `spikes/tooling/shared/veneer-map.mjs`.

- It calls `transformModule(source, filename)` of `@veneer-ts/compiler` (from the built file `packages/compiler/dist/index.js`). The result has `code`, `changed`, `map` (source map v3) and `literals`.
- It decodes `mappings` with `decode` from `@jridgewell/sourcemap-codec`. Then it makes a list of segments. In a "same" segment, the source and the rewrite have the same text. Each other segment is an edit.
- It gives these functions: `toSourceStart(offset)`, `toSourceEnd(offset)`, `isSame(from, to)` and `toGenerated(offset)`. Each prototype uses only these functions.
- `spikes/tooling/shared/check-map.mjs` checks that the segments cover all of the two texts.

## 3. Glint 2

### 3.1 Versions

- @glint/ember-tsc 1.14.5, @glint/tsserver-plugin 2.7.18 and @glint/template 1.11.2. These are the npm `latest` versions on 2026-12-06. TypeScript 6.0.3. ember-source 7.4.2.
- VS Code extension typed-ember.glint2-vscode 1.4.2 (glint repo commit f0c977a, 2026-12-04, `packages/vscode/package.json`).

### 3.2 Stock result for each form

The probe files are `spikes/tooling/glint/stock-probe/src/f1-js-array.gts` to `f8-text-dollar.gts`.

| Form | Stock `ember-tsc` |
|---|---|
| `{{["a", "b"]}}` | No parse error, but a wrong type error: TS2322 "Type 'string' is not assignable to type 'string[]'". The parser reads an escaped path segment. |
| `{{ {key: "date"} }}` | TS0 parse error. |
| `` {{`${@count} new`}} `` | The process stops: "No interpolated values in template strings". |
| `{{["Tom" "Katie" @person]}}` | TS1005 errors. Glint makes TypeScript that is not valid. |
| `{{hello="Hello"}}` and `(k=v)` | TS0 "Hash literals are not supported". |
| `{{this.#target}}` | TS7053. Glint reads a property with the name `"#target"`. |
| `<p>costs ${x}</p>` (plain text) | The process stops, as for a template string. |

The stop comes from `assert(ts.isNoSubstitutionTemplateLiteral(node.template), 'No interpolated values in template strings')` in @glint/ember-tsc `lib/transform/template/inlining/tagged-strings.js:13`.

### 3.3 Hook

Glint 2 has no public hook for a source transform:

- `GlintEnvironment.load` always uses the built-in ember-template-imports environment. It does not load an environment module (@glint/ember-tsc `lib/config/environment.js:19-45`).
- `ember-tsc` gives Volar one language plugin (`lib/cli/run-volar-tsc.js:29-33`). The tsserver plugin also gives one language plugin (@glint/tsserver-plugin `lib/typescript-server-plugin.js:158`, `languagePlugins: [gtsLanguagePlugin]`).

The prototype uses these facts:

- `VirtualGtsCode` is exported (`lib/index.js:3` and `:6`).
- `VirtualGtsCode.prototype.update(snapshot)` makes the TypeScript of a file (`lib/volar/gts-virtual-code.js:77`). The constructor calls `update` (`:73`).

The prototype wraps `update` in 5 steps:

1. Rewrite the source with `transformModule`.
2. Call the stock `update` with the rewrite.
3. Put the source back as the root snapshot.
4. Move each Volar mapping from the rewrite to the source. A mapping is `{ sourceOffsets, generatedOffsets, lengths, generatedLengths?, data }` (@volar/source-map `lib/sourceMap.d.ts`). The prototype splits a mapping with the same length along the "same" segments, so the mapping keeps its features. It covers each edit with a wide mapping that is for verification only.
5. Change a `LiteralError` into one Glint transform error at the Veneer line and column.

### 3.4 Prototype

The files are in `spikes/tooling/glint/`:

- `veneer-glint.mjs` contains `installVeneer(VirtualGtsCode)`, the wrapper of `update`.
- `veneer-tsc.mjs` is the CLI. It installs the wrapper, then runs `lib/cli/run-volar-tsc.js` of ember-tsc. Start it in the folder of the tsconfig.
- `probe/node_modules/veneer-glint-tsserver-plugin/index.cjs` is the tsserver plugin. It loads @glint/ember-tsc from the workspace with jiti, as @glint/tsserver-plugin does (`loadEmberTscFromWorkspace`, glint repo `packages/tsserver-plugin/src/typescript-server-plugin.ts:53`). jiti keeps the module in the CommonJS cache, so both plugins get the same class.
- The test apps are `app/` (all forms), `app-bad/` (a Veneer syntax error) and `app-ls/` (for tsserver).

What the tests prove:

- `glint/test-cli.mjs`:
  - Stock `ember-tsc` stops on `app/`.
  - `veneer-tsc` on `app/` gives exactly 4 diagnostics, each at the correct line and column:
    - `src/broken.gts(6,33) TS2339`: `this.missing` in `{{["a", this.missing]}}`.
    - `src/errors.gts(6,15) TS2322`: `[1, "b"]` is not `string[]`.
    - `src/errors.gts(7,36) TS2322`: `dir: "sideways"`.
    - `src/errors.gts(8,13) TS2741`: `{{hello="Hello"}}` has no `target`.
  - There is no false error in `veneer-forms.gts` (which has each form), `plain.gjs` or `parts.gts`.
  - On `app-bad/`, it gives `src/bad-literal.gts(7,12) error TS0: Veneer: The class has no private name "#nope".`
- `glint/test-tsserver.mjs --veneer` runs tsserver with `--globalPlugins @glint/tsserver-plugin`, as the VS Code extension does:
  - It gives the same diagnostics, at the same places.
  - Hover works. `@count` in a template string gives `number`, `@person` in `[a b]` gives `string`, `key` in `{key: ...}` gives `SortSpec.key`, and `hello` in `{{hello=...}}` gives a result.
  - Go-to-definition works. `@person` goes to `src/veneer-forms.gts:4:77`, and `<Sorter>` goes to `src/parts.gts:12:14`.
  - A stock control file gives the same results as without Veneer.
- `glint/test-tsserver.mjs` with no flag runs stock Glint. Glint stops in tsserver: `glint/tsserver-stock.log` shows "No interpolated values in template strings". No file gets diagnostics, hover or definition, and this includes the stock control file.

To use the plugin in an app, list it in `compilerOptions.plugins` of `tsconfig.json`. tsserver enables the tsconfig plugins before the global plugins (`enablePluginsWithOptions`, `typescript/lib/typescript.js:190047-190068`). The Glint extension gives its plugin as a global plugin (`typescriptServerPlugins`, glint repo `packages/vscode/package.json:77`).

### 3.5 What maps back

| Feature | Result |
|---|---|
| Diagnostics (CLI and editor) | Yes, at the correct line and column. |
| Hover | Yes, for names in each form. No, for `this.#name`. |
| Go-to-definition | Yes, for arguments and components in each form. No, for `this.#name`. |
| Veneer syntax errors | Yes, as TS0 at the Veneer line and column. |
| Completions, references, rename | Not tested. |
| Formatting | Glint does not format. |

### 3.6 Gaps

1. The hook is a monkey patch of an internal class. Pin the Glint versions, and run the tests on each Glint release.
2. Glint renames a template name that starts with `__` to `____name` (`makeJSSafe`, `lib/transform/template/template-to-typescript.js:1787-1791`). The prototype renames `__veneer_private_` to `veneer_private___`, which has the same length. Fix this in the compiler (section 7).
3. Hover and definition do not work for `this.#name`, because the rewrite calls an accessor. To fix this, map the accessor call to the private field, or add a mapping from `#name` to the field declaration.
4. A Veneer syntax error is a syntactic diagnostic, so `tsc` does not show the semantic diagnostics of the program. Stock parse errors have the same effect.
5. The Glint VS Code extension also starts a separate language server process, `glint-language-server` (glint repo `packages/vscode/src/extension.ts:404` and `:479`). This process gives the syntactic features: HTML completion, folding, symbols and component hover (@glint/ember-tsc `lib/volar/language-server.js:159-173`). The tsserver plugin does not patch this process. I did not test it. A patch needs an entry point that installs the wrapper and then loads `lib/volar/language-server.js`. The extension resolves `@glint/ember-tsc/bin/glint-language-server` from `glint2.libraryPath` only, so this needs an upstream setting or hook.
6. If `glint2.emberTscSource` is `bundled`, or the workspace has no @glint/ember-tsc, the Glint plugin uses the copy in the extension (`loadEmberTscFromBundled`, `typescript-server-plugin.ts:72`). The Veneer plugin then patches a different copy. Make a workspace @glint/ember-tsc a requirement.
7. tsserver finds a tsconfig plugin only in the plugin probe locations and in the `node_modules` of the TypeScript that runs (`getGlobalPluginSearchPaths`, `typescript.js:189285-189291`). In VS Code, use the workspace TypeScript version, or give the plugin from a VS Code extension. I did not test the order of 2 global plugins.
8. With TypeScript 7, the Glint extension starts the native TypeScript server with `runExternalCode` and the tsconfig `contentMappers` (`extension.ts:695-720`). The patch does not apply there. Veneer then needs a content mapper that wraps ember-content-mapper 0.5.0. That mapper calls `rewriteModuleStandalone` of ember-tsc (`src/requests/transform.js:9` and `:93`) and returns `SpanMapping` tuples (`src/protocol.ts:140-147`). The protocol is in https://github.com/microsoft/typescript-go/pull/4712 and https://github.com/microsoft/TypeScript/pull/63936. A Veneer mapper rewrites the source, calls the Ember mapper, and composes the span mappings with the Veneer map. I did not make a prototype for this.
9. Plain text with `${` still stops Glint when Veneer is installed (`glint/probe-f8/`). Report this bug to Glint.

### 3.7 Estimate

M for `@veneer-ts/glint` (CLI, tsserver plugin, and tests on each release). M more for the TypeScript 7 content mapper. The language server process needs upstream work first.

## 4. Prettier

### 4.1 Versions

prettier 3.10.2 and prettier-plugin-ember-template-tag 2.1.8 (npm `latest`). Prettier includes its own copy of @glimmer/syntax for the `glimmer` parser.

### 4.2 Stock result

The probe files are in `spikes/tooling/prettier/stock-probe/`, with each form as `.hbs` and `.gts`:

- `{{["a", "b"]}}` and `{{["Tom" "Katie" @person]}}`: no error. Prettier keeps the text, because it reads an escaped path segment.
- `{ key: ... }` and template strings: SyntaxError "Expecting 'OPEN_SEXPR', 'ID', 'OPEN_ARRAY', ...".
- `{{k=v}}` and `(k=v)`: SyntaxError "Hash literals are not supported".
- `{{this.#target}}`: no error, but the output is `{{this.[#target]}}`. The printer puts each path part that contains `#` in brackets (`PATH_EXPRESSION_FORBIDDEN_CHARACTERS`, prettier repo `src/language-handlebars/printer-glimmer.js:807-830`, with a copy in `upstream/prettier-src/`). For Veneer, this changes the meaning.

### 4.3 Hook

- Prettier finds a parser by name with `findLast` over the plugins (`getParserPluginByParserName`, `prettier/index.mjs:18618`). Thus a plugin that comes after the other plugins can give its own `glimmer` parser.
- prettier-plugin-ember-template-tag formats each `<template>` with `textToDoc(text, { ..., parser: 'glimmer' })` (repo `src/printers/print.ts:46-56`), so it also uses the Veneer parser.
- `parser.preprocess(text, options)` gives the text that Prettier parses. Prettier sets `options.originalText` to that text (`parse7`, `prettier/index.mjs:18831-18834`; https://prettier.io/docs/plugins#parsers).

### 4.4 Prototype

The plugin is `spikes/tooling/prettier/prettier-plugin-veneer.mjs`. It has 3 parts:

1. `preprocess` masks each `.#` with a letter, then applies the Veneer rewrite.
2. `parse` calls the stock glimmer parser, then marks each node that the rewrite made.
3. `print` uses the stock printer. For a marked node, it prints the Veneer form: `[a, b]`, `[a b]`, `{ k: v }`, `(k=v)`, `{{k=v}}`, `` `a${b}` `` or `this.#name`. It breaks long literals over lines with the Prettier doc builders `group`, `indent`, `softline`, `line` and `join`.

The config is `spikes/tooling/prettier/.prettierrc.json`: `"plugins": ["prettier-plugin-ember-template-tag", "./prettier-plugin-veneer.mjs"]`. The Veneer plugin must be the last plugin in the list.

`prettier/test.mjs` proves these 5 points:

1. Stock Prettier fails on the forms in `fixtures/forms.hbs` and `fixtures/forms.gts`, or it writes `this.[#target]` (`fixtures/private.gts`).
2. With the plugin, the output keeps each Veneer form. The expected output is in `fixtures/forms.formatted.hbs` and `fixtures/forms.formatted.gts`.
3. The output is idempotent: `format(output) === output`.
4. The output has the same meaning. The Veneer rewrite of the input and the rewrite of the output give the same stock template after a stock format.
5. For templates with no Veneer form, the plugin gives the same output as stock Prettier. The test uses `fixtures/plain.hbs`, `component.hbs`, `route-template.hbs` and `template-components.gts` from the vsc-ember-syntax fixtures, and `glint/app/src/control.gts`.

### 4.5 Gaps

1. The plugin prints the text of a template string as it is. This is correct, but the expressions in `${...}` get only the formatting of the stock printer.
2. The prototype hides `.#` with a mask letter (`ǂ`). If a template contains that letter, the plugin stops with an error. The product needs a better method, for example a rewrite of `.#` in the compiler for template text only.
3. I tested only the default options. Also test `singleQuote`, `printWidth` and `bracketSameLine`.
4. I did not test range formatting or the cursor offset.

### 4.6 Estimate

S.

## 5. ember-template-lint and eslint-plugin-ember

### 5.1 Versions

ember-template-lint 7.9.4. eslint 10.16.0, eslint-plugin-ember 13.11.10 (with 138 `template-*` rules and the config `template-lint-migration`), and ember-eslint-parser 0.16.1.

### 5.2 Stock result

The probe files are in `spikes/tooling/lint/stock-probe/`, and the script is `lint/probe-stock-etl.mjs`.

- ember-template-lint: in `.hbs`, `{{["a", "b"]}}` gives a wrong `no-implicit-this` result ("Ambiguous path '"a", "b"'"). Each of the other forms gives a parse error with no line and no column.
- ESLint: the file gets one parse error, and its line and column are `undefined` (`lint/eslint-stock.out`). No rule runs on the file.

### 5.3 Hook

- ember-template-lint has no parser hook. It parses each template with `parse` of ember-template-recast (`ember-template-lint/lib/linter.js:1` and `:557-563`). A plugin can give only rules and configs (repo `docs/plugins.md`). The Node API is `linter.verify({ source, filePath })` (repo `docs/node-api.md`).
- ESLint has processors (https://eslint.org/docs/latest/extend/custom-processors). A string block keeps the file name and the config of the file (`eslint/lib/services/processor-service.js:73`, `eslint/lib/linter/linter.js:952`). Thus ember-eslint-parser and the `ember/template-*` rules run on the rewrite. The eslint-plugin-ember configs set `processor: 'ember/noop'` for `.gjs` and `.gts` (`eslint-plugin-ember/lib/recommended.mjs:34` and `:52`), so the Veneer processor also calls that `noop` postprocess.

### 5.4 Prototypes

The files are in `spikes/tooling/lint/`:

- `veneer-template-lint.mjs` contains `verify(linter, { source, filePath })`. It rewrites the source, calls `linter.verify`, and moves each result back to the source. Note that ember-template-lint counts `column` from 0.
- `eslint-plugin-veneer.mjs` contains the processor `veneer`. `preprocess` gives the rewrite. `postprocess` moves each message back to the source. It keeps a fix only when the fix changes text that the rewrite does not change.
- `fixtures/eslint.config.mjs` uses `template-lint-migration` and the gts config. With `VENEER=1`, it also uses the processor.

What the tests prove:

- `lint/test-template-lint.mjs`: there is no false parse error in `forms.hbs` or `forms.gts`. The real violations are at the correct places: `7:43 no-inline-styles` and `8:17 no-action` in `forms.hbs`, and `14:47` and `15:21` in `forms.gts`. `bad.hbs` gives `2:5 veneer-literals: Two commas give an empty item. Remove one comma.`
- `lint/test-eslint.mjs`: stock ESLint gives one parse error with no position. With the processor, ESLint gives `forms.gts:14:48 ember/template-no-inline-styles` and `forms.gts:15:22 ember/template-no-action`.

### 5.5 Gaps

1. The rewrite of `this.#name` causes 2 false results. `{{(__veneer_private_name this)}}` gives `no-unnecessary-curly-parens`, and the accessor `let` gives `ember/template-no-let-reference`. The prototypes remove these results with a filter. Fix the cause in the compiler (section 7).
2. Rules that look at the helpers `array`, `hash` and `concat` see the rewrite. Test each rule of the recommended configs on each form.
3. The ember-template-lint wrapper gives no fixes, because `--fix` needs a map from each fix to the source. The ember-template-lint CLI cannot use the wrapper, so a Veneer CLI (`veneer-template-lint`) must copy the CLI options. eslint-plugin-ember now has the ember-template-lint rules, so the ESLint path is better.
4. The Ember Language Server runs the ember-template-lint of the project, not the wrapper (section 6.4).

### 5.6 Estimate

ESLint processor: S. ember-template-lint Node API wrapper: S. ember-template-lint CLI: M.

## 6. Editors

### 6.1 VS Code Glint extension

See also section 3. The extension typed-ember.glint2-vscode 1.4.2 has 3 paths:

1. tsserver with the global plugin `glint-tsserver-plugin-pack` (`packages/vscode/package.json:77`). The Veneer tsserver plugin works on this path (proof in section 3.4).
2. A separate Glint language server (`extension.ts:404`). The plugin does not patch it (gap 5 in section 3.6).
3. TypeScript 7 with content mappers (`extension.ts:695-720`). This path needs a Veneer content mapper (gap 8 in section 3.6).

### 6.2 TextMate grammar

The version is lifeart.vscode-glimmer-syntax 1.0.53 (repo `vsc-ember-syntax`, commit 715c2d7). The extension EmberTooling.vscode-ember recommends it (`README.md:11`). The Glint extension gives no grammar: its `packages/vscode/package.json` has no `grammars`.

Files and scopes (repo `vsc-ember-syntax`):

- `syntaxes/text.html.ember-handlebars.json`, made from `syntaxes/src/text.html.ember-handlebars.mjs`. The root scope is `text.html.ember-handlebars`.
- `syntaxes/source.gts.json` and `syntaxes/source.gjs.json`, with the root scopes `source.gts` and `source.gjs`. A `<template>` has the scope `meta.js.embeddedTemplateWithoutArgs` or `meta.js.embeddedTemplateWithArgs` (`syntaxes/src/inline.template.mjs:9` and `:45`).
- `syntaxes/inline.hbs.json`, with the scope `inline.hbs`. It is injected into `source.js` and `source.ts` (`package.json:152`).
- These rules start a mustache with the scope `entity.expression.ember-handlebars`: `glimmer-literal-expression` (`src/text.html.ember-handlebars.mjs:338`), `glimmer-expression-property` (`:469`), `glimmer-expression` (`:511`) and `glimmer-control-expression` (`:579`).
- These rules scope the content of a mustache: `glimmer-supexp-content` (`:551`), `glimmer-subexp` (`:602`, scope `entity.subexpression.ember-handlebars`), `glimmer-parameter-value` (`:645`), `glimmer-parameter-name` (`:660`, scope `variable.parameter.name.ember-handlebars`), `param` (`:220`), and the string rules (`:86`, `:107`).
- An argument in a tag uses `glimmer-argument` (`:1143`), with the scope `entity.other.attribute-name.ember-handlebars.argument`, inside `meta.tag.any.ember-handlebars`.

Stock result (`editors/tokenize.mjs` with no flag):

- `{{[` and `` {{` `` (array, nested literal, template string, `[a b]`): no begin pattern matches. The text gets only `meta.tag.any.ember-handlebars` in a tag, and no expression scope in text.
- `{{ {key: "date"} }}`: this is a mustache, but `key` gets `support.function`.
- `(k=v)`: `(` gets `string.regexp`, and `k` gets `support.function`.
- `{{hello="Hello"}}`: `hello` gets `support.function`, as for a helper call.
- `{{this.#target}}`: `#` gets no scope.
- No form changes the scopes of the lines that follow it. The grammar recovers at the end of each line.

The prototype files are in `spikes/tooling/editors/`:

- `veneer.mustache.injection.json`, scope `source.veneer.mustache`. It starts each mustache that the stock grammar does not start: array, template string, object, `(k=v)` and `k=v`. Its selector is `L:text.html.ember-handlebars -entity.expression.ember-handlebars -comment`, plus the same for `meta.js.embeddedTemplateWithoutArgs` and `meta.js.embeddedTemplateWithArgs`. The object form needs a space after `{{`, so `{{{` (triple curlies) keeps the stock scopes.
- `veneer.literal.injection.json`, scope `source.veneer.literal`. It scopes the literals in each mustache. Its selector is `L:entity.expression.ember-handlebars -string -comment`.
  - The new scopes are `meta.array.literal.veneer`, `meta.object.literal.veneer`, `meta.object-literal.key.veneer`, `string.template.veneer`, `meta.template.expression.veneer`, `meta.hash.literal.veneer`, `variable.other.property.private.veneer`, and punctuation scopes.
  - Strings, numbers, paths and `k=` use the stock rules (`text.html.ember-handlebars#glimmer-supexp-content`).
- `tokenize.mjs` is a test with vscode-textmate 9.4.1 and vscode-oniguruma 2.0.1. For `source.ts`, `source.js`, `text.html.basic` and `source.css`, it uses the external grammars of tm-grammars 1.32.22. It checks 15 forms in `.hbs` and in `.gts`, which is 30 cases. For each case, it checks 3 things: the mustache has `entity.expression.ember-handlebars`, each token has the expected Veneer scope, and the lines after the form are the same as stock.
- `regression.mjs` tokenizes the 18 `.hbs`, `.gjs` and `.gts` fixtures of `vsc-ember-syntax/tests/fixtures` and `glint/app/src/control.gts`, with and without the injections. The result is 497 lines with 0 lines that have other scopes.
- `scopes.mjs` prints the full scope stack of each token of a file. It is a tool for the work.

The hook: vscode-textmate adds the grammars that the registry gives for the root scope (`_collectInjections` in `vscode-textmate/release/main.js`). In VS Code, an extension gives these grammars with `injectTo` in `contributes.grammars`. `vsc-ember-syntax/package.json:152` does the same for `inline.hbs`. A Veneer extension adds this:

```json
"contributes": { "grammars": [
  { "scopeName": "source.veneer.mustache", "path": "./syntaxes/veneer.mustache.injection.json",
    "injectTo": ["text.html.ember-handlebars", "source.gts", "source.gjs"] },
  { "scopeName": "source.veneer.literal", "path": "./syntaxes/veneer.literal.injection.json",
    "injectTo": ["text.html.ember-handlebars", "source.gts", "source.gjs"] }
] }
```

Gaps:

1. I did not test the grammars in VS Code. The test uses the same library that VS Code uses (vscode-textmate).
2. The grammars do not cover `hbs` tagged templates in `.js` and `.ts` files (`inline.hbs`).
3. GitHub and Shiki use their own copies of the grammars (tm-grammars ships `glimmer-ts` and `glimmer-js`). These copies do not get the injection.
4. Themes color `meta.object-literal.key` and `variable.other.property` as in JavaScript. If a theme has no rule for these scopes, it shows the default color.

Estimate: S, including the VS Code extension package.

### 6.3 tree-sitter-glimmer

The version is tree-sitter-glimmer 1.6.0 (repo commit c67a736, 2026-07-03). The npm `latest` is 1.4.0. tree-sitter-glimmer-javascript and tree-sitter-glimmer-typescript inject the `glimmer` language into each `<template>` (`queries/glimmer_javascript/injections.scm`). nvim-treesitter includes the `glimmer` parser (repo `README.md:15`).

Files and rules (repo `tree-sitter-glimmer`):

- `grammar.js:259`: `identifier: /[^<>"'/={}()\s\.,!|]+/`. This regex accepts `#`, `[`, `]` and `` ` ``.
- `grammar.js:267-275`: `_expression` (number, string, boolean, `sub_expression`, `path_expression`, `identifier`).
- `grammar.js:277-278` is `hash_pair`, `:280-285` is `mustache_statement`, `:287-288` is `sub_expression`, and `:299-303` is `helper_invocation`, which must have a helper name.
- `queries/glimmer/highlights.scm` has captures for `mustache_statement`, `helper_invocation`, `hash_pair key: (identifier) @property`, and others.

Stock result (`tree-sitter parse` with CLI 0.26.3, fixtures `editors/ts-fixtures/*.hbs`):

- `{{["a", "b"]}}`, `{ key: ... }`, template strings, `(k=v)` and `{{k=v}}` give `ERROR` nodes.
- `{{[a b]}}` gives no error, but the tree is wrong: a helper `[a` with an argument `b]`.
- `{{this.#target}}` gives a correct `path_expression`, because `identifier` accepts `#`.

The prototype files are in `spikes/tooling/editors/tree-sitter-veneer/`:

- `grammar.js` extends the upstream grammar with `grammar(glimmer, {...})`.
  - It adds the rules `array_literal`, `object_literal`, `pair`, `property_identifier`, `template_literal`, `template_chars`, `template_substitution` and `hash_literal`.
  - It adds a bare hash to `mustache_statement`.
  - It removes `[`, `]` and `` ` `` from `identifier`.
- `src/scanner.c` is the upstream external scanner, with changed names.
- `queries/highlights.scm` has captures for the new nodes: `@property`, `@string`, `@punctuation.bracket` and `@punctuation.special`.
- `test/corpus/` has the 10 upstream corpus files (44 tests) and `veneer.txt` (7 tests).
- Result: `tree-sitter test` passes 51 of 51 tests. `tree-sitter query` on `editors/ts-fixtures/10-highlight.hbs` gives `@property` for the object keys, `@string` for the template string, and bracket captures.

Gaps:

1. The array rule accepts a mix of the two forms (`[a, b c]`), but the compiler rejects a mix.
2. The upstream `@variable` queries do not look into the new nodes. Extend them.
3. Neovim, Zed and Helix pin a revision of the parser. They get the change only after an upstream release and an update of the pin.

Estimate: M (upstream PR, queries, and the release in each editor).

### 6.4 Ember Language Server

The version is @ember-tooling/ember-language-server 2.30.9, in EmberTooling.vscode-ember 3.0.61. The last commit of the server repo is f38b2b6, of 2026-02-02.

- The server parses templates with `preprocess` of @glimmer/syntax in many places: hover (`src/hover-provider/entry.ts:72`), definition (`src/definition-providers/template.ts:31` and `glimmer-script.ts:43`), completion (`src/completion-provider/template-completion-provider.ts:30` and `src/utils/glimmer-template.ts:89`), folding, symbols and usages. It has no transform hook.
- The addon API gives `onInit(server, project)` (`src/utils/addon-api.ts:60`) and `project.addLinter(cb)` (`src/project.ts:134`; the `Linter` type is at `:23`). The server runs each addon linter on each change (`src/server.ts:597-617`).
- The built-in linting runs the ember-template-lint of the project (`src/template-linter.ts:310`). The setting `els.local.useBuiltinLinting` turns it off (`src/server.ts:135-139`; `vscode-ember/package.json:102`).

Result: with Veneer forms, the template features fail in each template that has a Veneer form, and the built-in linting shows parse errors.

Recommendation: do not support this server. Tell users to set `els.local.useBuiltinLinting` to `false`, and to use Glint and ESLint. If necessary, an addon can give the Veneer ESLint results with `addLinter`. Full support has the estimate L.

## 7. Changes for the compiler

1. Export the position map (the functions of `shared/veneer-map.mjs`) from `@veneer-ts/compiler`, because each tool needs it. Test it in the compiler package.
2. Do not start the accessor name with `__`, because Glint renames such names (`makeJSSafe`). With a name such as `veneer_private_<name>`, the Glint hook needs no rename.
3. If possible, do not use a module `let` for the accessors, because `ember/template-no-let-reference` reports it. For example, use one `const` object with one property for each accessor, and set the properties in the static block.
4. Where the position allows it, write `{{this.#name}}` as `{{veneer_private.name this}}`, a helper call with no parentheses. Then `no-unnecessary-curly-parens` does not report it.

## 8. Recommended build order

1. Make the compiler changes of section 7 (S). Each tool depends on them.
2. Make `@veneer-ts/glint`: the `veneer-tsc` CLI and the tsserver plugin (M). This gives type errors in CI and in the editor. Without it, stock Glint stops on each project that has a template string. At the same time, send the `${` bug to Glint.
3. Make `prettier-plugin-veneer` (S). The gate runs `prettier --check .`, and stock Prettier changes the meaning of `this.#name` with no error.
4. Make the ESLint processor (S). The gate runs `eslint .`.
5. Make the VS Code extension with the 2 injection grammars (S). This extension can also give the tsserver plugin (gap 7 in section 3.6).
6. Make the ember-template-lint wrapper (S), but only for users who keep ember-template-lint.
7. Make the TypeScript 7 content mapper (M) when the Glint extension uses TypeScript 7 by default.
8. Send a PR to tree-sitter-glimmer (M).
9. Do no work for the Ember Language Server. Document the setting.

## 9. Suggested package layout

| Package | Folder | Contents |
|---|---|---|
| `@veneer-ts/compiler` (exists) | `packages/compiler` | Add the position map. |
| `@veneer-ts/glint` | `packages/glint` | `installVeneer`, the bin `veneer-tsc`, the tsserver plugin entry (CommonJS), and later the content mapper (`@veneer-ts/glint/content-mapper`). Peer: `@glint/ember-tsc`, with a pinned range. |
| `prettier-plugin-veneer` | `packages/prettier-plugin` | The parser and the printer. Peers: `prettier` and `prettier-plugin-ember-template-tag`. The name follows the Prettier naming rule for plugins. `@veneer-ts/prettier-plugin` is also possible. |
| `@veneer-ts/eslint-plugin` | `packages/eslint-plugin` | The processor `veneer`, and a flat config that sets it for `.gjs` and `.gts`. Peers: `eslint` and `eslint-plugin-ember`. |
| `@veneer-ts/template-lint` | `packages/template-lint` | The `verify` wrapper (optional). Peer: `ember-template-lint`. |
| `veneer-vscode` (VS Code extension) | `packages/vscode` | The 2 injection grammars, and the tsserver plugin as `typescriptServerPlugins`. |
| tree-sitter | upstream PR | No package in Veneer. |

## 10. What upstream has and plans

- The Handlebars parser has the upstream forms. This is true for @glimmer/syntax 0.97.0 (npm `latest`) and for ember-source 7.4.2 (`dist/dev/packages/shared-chunks/compiler-BHFFl-fv.js`):
  - `[a b]` has the token `OPEN_ARRAY` and the option `parseOptions.syntax.square`. The option is `'string'` by default, or `'node'`, or a function (@glimmer/syntax `dist/es/index.js:3095-3112`). With `'string'`, `[` starts an escaped path segment (`:2570-2575`). Thus stock tools read `{{[a b]}}` as a path.
  - For `(k=v)` and `{{k=v}}`, the parser makes a `HashLiteral` node (`:3103-3108` and `:3121-3127`). Then the normalizer stops with "Hash literals are not supported" (`:8577-8579`).
  - `.#name` has the lexer token `PRIVATE_SEP` (`:1121`).
  - The Veneer compiler README records the same facts for 7.4.2 and 7.6.0-alpha.5 (`packages/compiler/README.md:370-399`).
- The parser does not have the JavaScript forms (commas, `{ key: value }`, template strings).
- I searched these clones for `ArrayLiteral` and `HashLiteral`: Glint (f0c977a), Prettier (`printer-glimmer.js`), ember-template-lint (cf8046e), eslint-plugin-ember (f4cb448), ember-eslint-parser (36862c5), vsc-ember-syntax (715c2d7) and tree-sitter-glimmer (c67a736). No tool handles these nodes. I found no plan for the forms in these repos.
- Glint has a path to TypeScript 7 content mappers (ember-content-mapper 0.5.0, and the Glint extension at `extension.ts:695`). A Veneer content mapper can use the same protocol.
- Thus no tool supports `[a b]` or `(k=v)` today. When upstream turns on `square: 'node'` and the hash literals, Glint, Prettier and the linters must add support. Veneer can then remove the rewrite of these 2 forms from each hook, and keep only the JavaScript forms.

## 11. Files of the spike

All files are in `spikes/tooling/`:

- `shared/veneer-map.mjs` and `shared/check-map.mjs`
- `glint/veneer-glint.mjs`, `glint/veneer-tsc.mjs`, `glint/test-cli.mjs`, `glint/test-tsserver.mjs` and `glint/tsserver-plugin/index.cjs`, with the folders `glint/app/`, `glint/app-bad/`, `glint/app-ls/`, `glint/stock-probe/` and `glint/probe-f8/`
- `prettier/prettier-plugin-veneer.mjs`, `prettier/.prettierrc.json` and `prettier/test.mjs`, with the folders `prettier/fixtures/` and `prettier/stock-probe/`
- `lint/veneer-template-lint.mjs`, `lint/eslint-plugin-veneer.mjs`, `lint/test-template-lint.mjs`, `lint/test-eslint.mjs` and `lint/probe-stock-etl.mjs`, with the folders `lint/fixtures/` and `lint/stock-probe/`
- `editors/veneer.mustache.injection.json`, `editors/veneer.literal.injection.json`, `editors/tokenize.mjs`, `editors/regression.mjs` and `editors/scopes.mjs`, with the folders `editors/fixtures/`, `editors/tree-sitter-veneer/`, `editors/ts-fixtures/` and `editors/ts-probe/` (the tree-sitter CLI)
- `upstream/` (the clones for the line numbers) and `dl/` (tm-grammars and ember-content-mapper)