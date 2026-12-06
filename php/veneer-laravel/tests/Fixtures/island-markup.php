<?php

declare(strict_types=1);

// The cases of the island markup. Each case is a name, props and a body, and the markup that
// islandMarkup() of @veneer-ts/ssr makes for the same input. Markup::island() must give the same
// bytes.
//
// The cases of the Rails gem (ruby/veneer-rails/test/support/island_markup_cases.rb; the Django
// package has the same cases) come first, then the cases of the shared fixture of the monorepo
// (packages/ssr/tests/fixtures/island-markup.json), then the cases of this package.
//
// An empty JSON object is `new stdClass`: an empty PHP array is the JSON list `[]`. The props
// themselves are always an object, so empty props can also be `[]`.
//
// To make the markup again, run `composer fixtures` (Node 24 and the built packages: pnpm build
// in the root of the monorepo). It prints the markup of each case as a PHP string. Copy it into
// this file.

return [
    'a post card' => [
        'name' => 'PostCard',
        'props' => ['post' => ['title' => 'Hello', 'tags' => ['a', 'b']]],
        'body' => '<article><h1>Hello</h1></article>',
        'markup' => '<div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>{"post":{"title":"Hello","tags":["a","b"]}}</script><div data-veneer-root><article><h1>Hello</h1></article></div></div>',
    ],
    'an empty body and no props' => [
        'name' => 'PostCard',
        'props' => new stdClass,
        'body' => '',
        'markup' => '<div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>{}</script><div data-veneer-root></div></div>',
    ],
    'props that try to close the script tag' => [
        'name' => 'Comment',
        'props' => ['html' => '</script><!-- <b>&amp;</b> -->', 'lines' => "a\u{2028}b\u{2029}c"],
        'body' => '',
        'markup' => '<div data-veneer-island="Comment"><script type="application/json" data-veneer-props>{"html":"\\u003c/script\\u003e\\u003c!-- \\u003cb\\u003e\\u0026amp;\\u003c/b\\u003e --\\u003e","lines":"a\\u2028b\\u2029c"}</script><div data-veneer-root></div></div>',
    ],
    'escapes and Unicode' => [
        'name' => 'Card',
        'props' => [
            'quote' => '"q"',
            'backslash' => 'a\\b',
            'slash' => 'a/b',
            'controls' => "\u{0}\u{1}\u{8}\t\n\u{b}\u{c}\r\u{1f}",
            'delete' => "\u{7f}",
            'accents' => "caf\u{e9}",
            'cjk' => "\u{65e5}\u{672c}\u{8a9e}",
            'emoji' => "\u{1f600}",
        ],
        'body' => "<p>caf\u{e9} \u{65e5}\u{672c}\u{8a9e} \u{1f600}</p>",
        'markup' => "<div data-veneer-island=\"Card\"><script type=\"application/json\" data-veneer-props>{\"quote\":\"\\\"q\\\"\",\"backslash\":\"a\\\\b\",\"slash\":\"a/b\",\"controls\":\"\\u0000\\u0001\\b\\t\\n\\u000b\\f\\r\\u001f\",\"delete\":\"\u{7F}\",\"accents\":\"caf\u{E9}\",\"cjk\":\"\u{65E5}\u{672C}\u{8A9E}\",\"emoji\":\"\u{1F600}\"}</script><div data-veneer-root><p>caf\u{E9} \u{65E5}\u{672C}\u{8A9E} \u{1F600}</p></div></div>",
    ],
    'nested props and each JSON type' => [
        'name' => 'Table',
        'props' => [
            'string' => 'text',
            'zero' => 0,
            'negative' => -42,
            'large' => 9007199254740991,
            'yes' => true,
            'no' => false,
            'none' => null,
            'list' => [1, 'two', [3], ['four' => 4]],
            'empty_list' => [],
            'empty_object' => new stdClass,
            'nested' => ['a' => ['b' => ['c' => 'd']]],
        ],
        'body' => '<table></table>',
        'markup' => '<div data-veneer-island="Table"><script type="application/json" data-veneer-props>{"string":"text","zero":0,"negative":-42,"large":9007199254740991,"yes":true,"no":false,"none":null,"list":[1,"two",[3],{"four":4}],"empty_list":[],"empty_object":{},"nested":{"a":{"b":{"c":"d"}}}}</script><div data-veneer-root><table></table></div></div>',
    ],
    'a name with each kind of character' => [
        'name' => 'x9.Y_z-w',
        'props' => ['n' => 1],
        'body' => '<span>1</span>',
        'markup' => '<div data-veneer-island="x9.Y_z-w"><script type="application/json" data-veneer-props>{"n":1}</script><div data-veneer-root><span>1</span></div></div>',
    ],
    'the body is HTML, as it is' => [
        'name' => 'Note',
        'props' => ['text' => 'a & b'],
        'body' => '<p class="note">a &amp; b</p><!-- end -->',
        'markup' => '<div data-veneer-island="Note"><script type="application/json" data-veneer-props>{"text":"a \\u0026 b"}</script><div data-veneer-root><p class="note">a &amp; b</p><!-- end --></div></div>',
    ],
    'island-markup.json: PostCard' => [
        'name' => 'PostCard',
        'props' => ['post' => ['title' => 'Hello', 'tags' => ['ember', 'rails']]],
        'body' => '<article class="post-card"><h2>Hello</h2></article>',
        'markup' => '<div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>{"post":{"title":"Hello","tags":["ember","rails"]}}</script><div data-veneer-root><article class="post-card"><h2>Hello</h2></article></div></div>',
    ],
    'island-markup.json: PostCard with no tags' => [
        'name' => 'PostCard',
        'props' => ['post' => ['title' => 'Hello', 'tags' => []]],
        'body' => '',
        'markup' => '<div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>{"post":{"title":"Hello","tags":[]}}</script><div data-veneer-root></div></div>',
    ],
    'island-markup.json: Empty' => [
        'name' => 'Empty',
        'props' => [],
        'body' => '',
        'markup' => '<div data-veneer-island="Empty"><script type="application/json" data-veneer-props>{}</script><div data-veneer-root></div></div>',
    ],
    'island-markup.json: a.b-c_9' => [
        'name' => 'a.b-c_9',
        'props' => ['n' => 1, 'x' => 1.5, 'neg' => -2, 'zero' => 0, 'yes' => true, 'no' => false, 'none' => null],
        'body' => '<p>x</p>',
        'markup' => '<div data-veneer-island="a.b-c_9"><script type="application/json" data-veneer-props>{"n":1,"x":1.5,"neg":-2,"zero":0,"yes":true,"no":false,"none":null}</script><div data-veneer-root><p>x</p></div></div>',
    ],
    'island-markup.json: Escapes' => [
        'name' => 'Escapes',
        'props' => ['html' => '</script><script>alert(1)</script>', 'amp' => 'Tom & Jerry', 'gt' => 'a > b'],
        'body' => '',
        'markup' => '<div data-veneer-island="Escapes"><script type="application/json" data-veneer-props>{"html":"\\u003c/script\\u003e\\u003cscript\\u003ealert(1)\\u003c/script\\u003e","amp":"Tom \\u0026 Jerry","gt":"a \\u003e b"}</script><div data-veneer-root></div></div>',
    ],
    'island-markup.json: Separators' => [
        'name' => 'Separators',
        'props' => ['text' => "line\u{2028}para\u{2029}end"],
        'body' => '',
        'markup' => '<div data-veneer-island="Separators"><script type="application/json" data-veneer-props>{"text":"line\\u2028para\\u2029end"}</script><div data-veneer-root></div></div>',
    ],
    'island-markup.json: Unicode' => [
        'name' => 'Unicode',
        'props' => ['text' => "caf\u{e9} \u{2615} \u{65e5}\u{672c} \u{1f600}"],
        'body' => "<p>caf\u{e9}</p>",
        'markup' => "<div data-veneer-island=\"Unicode\"><script type=\"application/json\" data-veneer-props>{\"text\":\"caf\u{E9} \u{2615} \u{65E5}\u{672C} \u{1F600}\"}</script><div data-veneer-root><p>caf\u{E9}</p></div></div>",
    ],
    'island-markup.json: Quotes' => [
        'name' => 'Quotes',
        'props' => ['text' => 'say "hi" \\ back\\slash', 'nl' => "a\nb\tc\r", 'ctrl' => "\u{1}\u{1f}"],
        'body' => '',
        'markup' => '<div data-veneer-island="Quotes"><script type="application/json" data-veneer-props>{"text":"say \\"hi\\" \\\\ back\\\\slash","nl":"a\\nb\\tc\\r","ctrl":"\\u0001\\u001f"}</script><div data-veneer-root></div></div>',
    ],
    'island-markup.json: Nested' => [
        'name' => 'Nested',
        'props' => ['list' => [['a' => [1, [2, ['b' => 'c']]]]], 'key with space' => 'v', '' => 'empty key'],
        'body' => '',
        'markup' => '<div data-veneer-island="Nested"><script type="application/json" data-veneer-props>{"list":[{"a":[1,[2,{"b":"c"}]]}],"key with space":"v","":"empty key"}</script><div data-veneer-root></div></div>',
    ],
    'floats and integer keys, as in JavaScript' => [
        'name' => 'Chart',
        'props' => ['points' => [1.0, 0.25, 1e21, 1e-7, -0.0], 'b' => 'b', '7' => 'seven', '3' => 'three'],
        'body' => '<svg></svg>',
        'markup' => '<div data-veneer-island="Chart"><script type="application/json" data-veneer-props>{"3":"three","7":"seven","points":[1,0.25,1e+21,1e-7,0],"b":"b"}</script><div data-veneer-root><svg></svg></div></div>',
    ],
];
