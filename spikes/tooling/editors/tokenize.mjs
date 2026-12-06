// Tokenize each Veneer form with the stock vsc-ember-syntax grammars
// (lifeart.vscode-glimmer-syntax, upstream/vsc-ember-syntax at 715c2d7) and,
// with --veneer, with the Veneer injection grammar added.
// Usage: env -u NODE_PATH node editors/tokenize.mjs [--veneer] [--all]
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { loadWASM, OnigScanner, OnigString } = require('vscode-oniguruma');
const { INITIAL, parseRawGrammar, Registry } = require('vscode-textmate');

const VENEER = process.argv.includes('--veneer');
const ALL = process.argv.includes('--all');
const ember = resolve(here, '../upstream/vsc-ember-syntax');
const tmg = resolve(here, '../dl/tmg/package/grammars');

const paths = new Map([
  ['source.gts', `${ember}/syntaxes/source.gts.json`],
  ['source.gjs', `${ember}/syntaxes/source.gjs.json`],
  ['text.html.ember-handlebars', `${ember}/syntaxes/text.html.ember-handlebars.json`],
  ['inline.hbs', `${ember}/syntaxes/inline.hbs.json`],
  ['source.ts', `${tmg}/typescript.json`],
  ['source.js', `${tmg}/javascript.json`],
  ['text.html.basic', `${tmg}/html.json`],
  ['source.css', `${tmg}/css.json`],
  ['source.veneer.mustache', `${here}/veneer.mustache.injection.json`],
  ['source.veneer.literal', `${here}/veneer.literal.injection.json`],
]);
// Same as "injectTo" in upstream/vsc-ember-syntax/package.json, plus the Veneer grammar.
const injections = new Map([
  ['source.js', ['inline.hbs']],
  ['source.ts', ['inline.hbs']],
]);
if (VENEER) {
  for (const target of ['text.html.ember-handlebars', 'source.gts', 'source.gjs']) {
    injections.set(target, [...(injections.get(target) ?? []), 'source.veneer.mustache', 'source.veneer.literal']);
  }
}

const wasm = readFileSync(require.resolve('vscode-oniguruma/release/onig.wasm'));
await loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength));
const registry = new Registry({
  onigLib: Promise.resolve({
    createOnigScanner: (p) => new OnigScanner(p),
    createOnigString: (s) => new OnigString(s),
  }),
  loadGrammar: async (scope) => {
    const path = paths.get(scope);
    return path ? parseRawGrammar(readFileSync(path, 'utf8'), path) : null;
  },
  getInjections: (scope) => injections.get(scope),
});

// [name, form, expected [token text, scope that the token must have] with --veneer]
const FORMS = [
  ['js array (attribute)', '<TagList @tags={{["a", "b"]}} />',
    [['{{', 'entity.expression.ember-handlebars'], ['[', 'punctuation.definition.array.begin'], [',', 'punctuation.separator.comma'], [']', 'punctuation.definition.array.end'], ['}}', 'keyword.operator']]],
  ['js array (text)', '{{["a", this.missing]}}',
    [['{{', 'entity.expression.ember-handlebars'], ['[', 'meta.array.literal'], ['missing', 'support.function']]],
  ['js object', '<Sorter @sort={{ {key: "date", dir: "desc"} }} />',
    [['{', 'punctuation.definition.block'], ['key', 'meta.object-literal.key'], ['dir', 'meta.object-literal.key'], [':', 'punctuation.separator.key-value']]],
  ['nested', '<People @people={{[{name: "Ann", tags: ["x"]}]}} />',
    [['{{', 'entity.expression.ember-handlebars'], ['name', 'meta.object-literal.key'], ['tags', 'meta.object-literal.key'], ['[', 'meta.array.literal']]],
  ['multi-line object', '<Sorter @sort={{ {\n  key: "date",\n  dir: "desc"\n} }} />',
    [['key', 'meta.object-literal.key'], ['dir', 'meta.object-literal.key'], ['}}', 'keyword.operator']]],
  ['template string (attribute)', '<Badge @label={{`${@count} new`}} />',
    [['`', 'punctuation.definition.string.template.begin'], ['${', 'punctuation.definition.template-expression.begin'], ['count', 'support.function'], [' new', 'string.template']]],
  ['template string (text)', '{{`${@count} new`}}',
    [['{{', 'entity.expression.ember-handlebars'], [' new', 'string.template']]],
  ['upstream array', '<TagList @tags={{[a b]}} />',
    [['[', 'meta.array.literal'], ['a', 'support.function'], ['b', 'support.function']]],
  ['upstream hash', '<Greet @opts={{(k=v)}} />',
    [['(', 'punctuation.section.hash.begin'], ['k', 'variable.parameter.name'], ['v', 'support.function']]],
  ['hash in helper call', '{{if @count (hello="a") (hello="b")}}',
    [['(', 'meta.hash.literal'], ['hello', 'variable.parameter.name']]],
  ['bare hash', '{{hello="Hello" name=@name}}',
    [['hello', 'variable.parameter.name'], ['name', 'variable.parameter.name']]],
  ['private name', '{{this.#target}}',
    [['#', 'punctuation.definition.private'], ['target', 'variable.other.property.private']]],
  ['stock control', '<TagList @tags={{array "a" "b"}} />',
    [['array', 'keyword.control'], ['a', 'string.quoted.double']]],
  ['stock subexpression', '{{(concat "a" "b")}}',
    [['concat', 'support.function'], ['b', 'string.quoted.double']]],
  ['stock segment path', '{{this.items.[0]}}',
    []],
];

const short = (scopes) =>
  scopes.filter((s) => !/^(source\.(gts|gjs)|text\.html\.ember-handlebars|meta\.js\.embeddedTemplate|meta\.embedded\.block)/.test(s)).join(' ');

function tokenizeLines(grammar, lines) {
  let stack = INITIAL;
  return lines.map((text) => {
    const r = grammar.tokenizeLine(text, stack);
    stack = r.ruleStack;
    return r.tokens.map((t) => ({ text: text.slice(t.startIndex, t.endIndex), scopes: t.scopes }));
  });
}
const sig = (tokens) => tokens.map((t) => `${t.text}|${t.scopes.join(' ')}`).join('\n');

async function run(root, wrap) {
  const grammar = await registry.loadGrammar(root);
  let failures = 0;
  // Reference: the same wrapper with plain text in place of the form.
  const refLines = wrap('<b>plain</b>');
  const refIndex = refLines.findIndex((l) => l.includes('<b>plain</b>'));
  const refAfter = tokenizeLines(grammar, refLines).slice(refIndex + 1).map(sig).join('\n--\n');
  for (const [name, form, expected] of FORMS) {
    const formLines = form.split('\n');
    const lines = wrap(form).flatMap((l) => l.split('\n'));
    const first = lines.findIndex((l) => l.includes(formLines[0]));
    const last = first + formLines.length - 1;
    const toks = tokenizeLines(grammar, lines);
    const formToks = toks.slice(first, last + 1).flat();
    // Recovery: every line after the form must get the same scopes as in the reference.
    const recovered = toks.slice(last + 1).map(sig).join('\n--\n') === refAfter;
    const open = formToks.find((t) => t.text.trim().startsWith('{{'));
    const mustache = !!open && open.text.trim() === '{{' && open.scopes.some((s) => s.startsWith('entity.expression.ember-handlebars'));
    const missing = expected.filter(([text, scope]) => !formToks.some((t) => t.text === text && t.scopes.some((s) => s.includes(scope))));
    const ok = recovered && mustache && (!VENEER || missing.length === 0);
    if (!ok) failures++;
    console.log(`\n== ${root} :: ${name}: ${JSON.stringify(form)}`);
    console.log(`   mustache start scoped: ${mustache ? 'yes' : 'NO'}; later lines same as stock: ${recovered ? 'yes' : 'NO'}; expected Veneer scopes: ${expected.length - missing.length}/${expected.length}`);
    if (ALL || !ok) {
      for (const t of formToks) if (t.text.trim()) console.log(`   ${JSON.stringify(t.text).padEnd(22)} ${short(t.scopes)}`);
    }
  }
  return failures;
}

let failures = 0;
failures += await run('text.html.ember-handlebars', (f) => [`<div>`, `  ${f}`, `  <p>{{@count}}</p>`, `</div>`]);
failures += await run('source.gts', (f) => [
  `import Component from '@glimmer/component';`,
  `export default class Demo extends Component {`,
  `  #target = 1;`,
  `  <template>`,
  `    ${f}`,
  `    <p>{{@count}}</p>`,
  `  </template>`,
  `}`,
  `const after = 1;`,
]);
console.log(`\n${failures} form/root case(s) fail (${VENEER ? 'with' : 'without'} Veneer injection grammars)`);
if (VENEER && failures) process.exitCode = 1;
