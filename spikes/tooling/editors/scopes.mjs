// Print the full scope stack of every token on each line. Usage: node editors/scopes.mjs <rootScope> <file>
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { loadWASM, OnigScanner, OnigString } = require('vscode-oniguruma');
const { INITIAL, parseRawGrammar, Registry } = require('vscode-textmate');
const [root, file, ...rest] = process.argv.slice(2);
const here = new URL('.', import.meta.url).pathname;
const ember = `${here}../upstream/vsc-ember-syntax/syntaxes`, tmg = `${here}../dl/tmg/package/grammars`;
const paths = { 'source.gts': `${ember}/source.gts.json`, 'source.gjs': `${ember}/source.gjs.json`, 'text.html.ember-handlebars': `${ember}/text.html.ember-handlebars.json`, 'inline.hbs': `${ember}/inline.hbs.json`, 'source.ts': `${tmg}/typescript.json`, 'source.js': `${tmg}/javascript.json`, 'text.html.basic': `${tmg}/html.json`, 'source.css': `${tmg}/css.json`, 'source.veneer.mustache': `${here}veneer.mustache.injection.json`, 'source.veneer.literal': `${here}veneer.literal.injection.json` };
const veneer = rest.includes('--veneer');
const inj = { 'source.js': ['inline.hbs'], 'source.ts': ['inline.hbs'] };
if (veneer) for (const t of ['text.html.ember-handlebars', 'source.gts', 'source.gjs']) inj[t] = [...(inj[t] ?? []), 'source.veneer.mustache', 'source.veneer.literal'];
const wasm = readFileSync(require.resolve('vscode-oniguruma/release/onig.wasm'));
await loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength));
const reg = new Registry({ onigLib: Promise.resolve({ createOnigScanner: (p) => new OnigScanner(p), createOnigString: (s) => new OnigString(s) }), loadGrammar: async (s) => paths[s] ? parseRawGrammar(readFileSync(paths[s], 'utf8'), paths[s]) : null, getInjections: (s) => inj[s] });
const g = await reg.loadGrammar(root);
let stack = INITIAL;
readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
  const r = g.tokenizeLine(line, stack); stack = r.ruleStack;
  console.log(`${i + 1}: ${line}`);
  for (const t of r.tokens) { const text = line.slice(t.startIndex, t.endIndex); if (text.trim()) console.log(`    ${JSON.stringify(text).padEnd(20)} ${t.scopes.join(' | ')}`); }
});
