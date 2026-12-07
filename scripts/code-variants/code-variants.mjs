// A copy of ember-workbench/code-variants/code-variants.mjs in joegaudet.github.io (the hub kit).
// Do not edit this copy: change the source, then update each repo.

// The two variants of a code example on a Workbench site: stock Ember and Veneer.
// Plan: ~/dev/workbench-dogfood-plan.md, Phase 5. Rules: README.md in this folder.
//
// The author writes the stock Ember sample. The Veneer variant comes from `rewriteModule` of
// @veneer-ts/codemod (the code of `veneer adopt`), or from a hand-written ```<lang> veneer fence.
// The caller gives `rewriteModule`, so this file has no dependency.

const EXTENSION = {
  hbs: 'hbs',
  handlebars: 'hbs',
  glimmer: 'hbs',
  gts: 'gts',
  'glimmer-ts': 'gts',
  gjs: 'gjs',
  'glimmer-js': 'gjs',
};

const HELPERS = new Set(['array', 'hash', 'concat']);

/**
 * Returns { stock, veneer, same, source } and, when the codemod fails, `error`.
 * `source` is 'hand' for a hand-written Veneer variant, else 'codemod'.
 */
export function codeVariants(code, lang, { rewriteModule, veneer } = {}) {
  if (veneer !== undefined) return { stock: code, veneer, same: veneer === code, source: 'hand' };
  const same = { stock: code, veneer: code, same: true, source: 'codemod' };
  const ext = EXTENSION[lang];
  if (!ext) return same;
  // removeImports: the Veneer build starts at ember-source 7.4.2, where array and hash are keywords.
  const result = rewriteModule(code, `sample.${ext}`, { helpers: HELPERS, removeImports: true });
  if (result.status === 'rewritten' && result.code !== code) {
    return { stock: code, veneer: result.code, same: false, source: 'codemod' };
  }
  // A short sample is often not a full template. It stays the same, and the build can count it.
  return result.status === 'error' ? { ...same, error: result.message } : same;
}

const FENCE = /^```([\w-]*)(?:[ \t]+(veneer))?[ \t]*$/;

/** The code fences of a Markdown page, each with its hand-written Veneer fence, if any. */
export function fencePairs(markdown) {
  const pairs = [];
  const lines = markdown.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const open = FENCE.exec(lines[i]);
    if (!open) continue;
    const start = i + 1;
    while (i + 1 < lines.length && !/^```\s*$/.test(lines[i + 1])) i++;
    const code = lines.slice(start, i + 1).join('\n');
    i++; // the closing fence
    if (open[2]) {
      const last = pairs.at(-1);
      if (!last || last.veneer !== undefined) throw new Error(`a veneer fence at line ${start} has no stock fence before it`);
      last.veneer = code;
    } else {
      pairs.push({ lang: open[1], code, veneer: undefined });
    }
  }
  return pairs;
}
