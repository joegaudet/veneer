// Check that the Veneer injection grammars do not change the scopes of stock syntax.
// Tokenizes every .hbs/.gjs/.gts fixture of upstream/vsc-ember-syntax/tests/fixtures and the
// stock Glint fixture glint/app/src/control.gts, with and without the injections, and compares.
// Usage: env -u NODE_PATH node editors/regression.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { loadWASM, OnigScanner, OnigString } = require('vscode-oniguruma');
const { INITIAL, parseRawGrammar, Registry } = require('vscode-textmate');
const ember = resolve(here, '../upstream/vsc-ember-syntax');
const tmg = resolve(here, '../dl/tmg/package/grammars');
const paths = {
  'source.gts': `${ember}/syntaxes/source.gts.json`, 'source.gjs': `${ember}/syntaxes/source.gjs.json`,
  'text.html.ember-handlebars': `${ember}/syntaxes/text.html.ember-handlebars.json`, 'inline.hbs': `${ember}/syntaxes/inline.hbs.json`,
  'source.ts': `${tmg}/typescript.json`, 'source.js': `${tmg}/javascript.json`, 'text.html.basic': `${tmg}/html.json`, 'source.css': `${tmg}/css.json`,
  'source.veneer.mustache': `${here}/veneer.mustache.injection.json`, 'source.veneer.literal': `${here}/veneer.literal.injection.json`,
};
const wasm = readFileSync(require.resolve('vscode-oniguruma/release/onig.wasm'));
await loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength));
function registry(veneer) {
  const inj = { 'source.js': ['inline.hbs'], 'source.ts': ['inline.hbs'] };
  if (veneer) for (const t of ['text.html.ember-handlebars', 'source.gts', 'source.gjs']) inj[t] = [...(inj[t] ?? []), 'source.veneer.mustache', 'source.veneer.literal'];
  return new Registry({
    onigLib: Promise.resolve({ createOnigScanner: (p) => new OnigScanner(p), createOnigString: (s) => new OnigString(s) }),
    loadGrammar: async (s) => (paths[s] ? parseRawGrammar(readFileSync(paths[s], 'utf8'), paths[s]) : null),
    getInjections: (s) => inj[s],
  });
}
const stock = registry(false), veneer = registry(true);
const roots = { '.hbs': 'text.html.ember-handlebars', '.gjs': 'source.gjs', '.gts': 'source.gts' };
const tokenize = (g, text) => { let st = INITIAL; return text.split(/\r?\n/).map((l) => { const r = g.tokenizeLine(l, st); st = r.ruleStack; return r.tokens.map((t) => `${t.startIndex}:${t.scopes.join(' ')}`).join('\n'); }); };
const files = readdirSync(`${ember}/tests/fixtures`).filter((f) => roots[extname(f)]).map((f) => `${ember}/tests/fixtures/${f}`);
files.push(resolve(here, '../glint/app/src/control.gts'));
let changed = 0, lines = 0;
for (const file of files) {
  const root = roots[extname(file)];
  const text = readFileSync(file, 'utf8');
  const a = tokenize(await stock.loadGrammar(root), text), b = tokenize(await veneer.loadGrammar(root), text);
  const diff = a.map((x, i) => (x === b[i] ? null : i + 1)).filter(Boolean);
  lines += a.length; changed += diff.length;
  console.log(`${diff.length ? 'CHANGED' : 'same   '} ${file.replace(resolve(here, '..') + '/', '')}${diff.length ? ` lines ${diff.join(',')}` : ''}`);
  for (const n of diff.slice(0, 3)) console.log(`    ${n}: ${text.split(/\r?\n/)[n - 1]}`);
}
console.log(`\n${files.length} files, ${lines} lines, ${changed} lines with other scopes`);
if (changed) process.exitCode = 1;
