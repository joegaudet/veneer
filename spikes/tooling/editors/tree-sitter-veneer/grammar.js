// Prototype: extend tree-sitter-glimmer (upstream/tree-sitter-glimmer, 1.6.0 at c67a736)
// with the Veneer literal forms. Not a product; it shows the size of the change.
import glimmer from '../../upstream/tree-sitter-glimmer/grammar.js';

const commaSep1 = (rule) => seq(rule, repeat(seq(',', rule)), optional(','));

export default grammar(glimmer, {
  name: 'veneer_glimmer',

  rules: {
    // Upstream: /[^<>"'/={}()\s\.,!|]+/ (grammar.js line 259). Veneer also stops at [ ] and `.
    identifier: () => /[^<>"'/={}()\[\]`\s\.,!|]+/,

    _expression: ($, previous) =>
      choice(previous, $.array_literal, $.object_literal, $.template_literal, $.hash_literal),

    // {{k=v}}: a mustache with only hash pairs.
    mustache_statement: ($) =>
      seq(
        choice('{{', '{{~'),
        choice($._expression, $.helper_invocation, alias(repeat1($.hash_pair), $.hash_literal)),
        choice('}}', '~}}'),
      ),

    // ["a", "b"] and [a b]
    // Accepts both forms (and also a mix; the compiler rejects a mix).
    array_literal: ($) => seq('[', repeat(seq($._expression, optional(','))), ']'),

    // {key: "date", "dir": "desc"}
    object_literal: ($) => seq('{', optional(commaSep1($.pair)), '}'),
    pair: ($) =>
      seq(field('key', choice($.property_identifier, $.string_literal)), ':', field('value', $._expression)),
    property_identifier: () => /[A-Za-z_$][\w$]*/,

    // `${@count} new`
    template_literal: ($) =>
      seq('`', repeat(choice($.template_chars, $.template_substitution)), '`'),
    template_chars: () => token.immediate(prec(1, /([^`$\\]|\\.|\$[^{`])+/)),
    template_substitution: ($) => seq('${', choice($._expression, $.helper_invocation), '}'),

    // (k=v)
    hash_literal: ($) => seq('(', repeat1($.hash_pair), ')'),
  },
});
