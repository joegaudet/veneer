<?php

declare(strict_types=1);

// The cases of the state script. Each case is a state and the tag that stateScript() of
// @veneer-ts/ssr makes for the same JSON value. Markup::stateScript() must give the same bytes.
//
// The cases of the Rails gem (ruby/veneer-rails/test/support/state_tag_cases.rb) come first,
// then the cases of the Django package (python/veneer-django/tests/test_state.py), then the
// cases of this package: floats and integer keys. The Django case "lone surrogates" is not
// here: a PHP string is UTF-8 bytes, so it cannot hold a lone surrogate (see MarkupTest).
//
// An empty JSON object is `new stdClass`: an empty PHP array is the JSON list `[]`.
//
// To make the tags again, run `composer fixtures` (Node 24 and the built packages: pnpm build in
// the root of the monorepo). It prints each tag as a PHP string. Copy the tags into this file.

return [
    'a number' => [
        'state' => ['url' => '/', 'props' => ['n' => 1]],
        'script' => '<script type="application/json" id="veneer-state">{"url":"/","props":{"n":1}}</script>',
    ],
    'a prop that tries to close the script tag' => [
        'state' => ['url' => '/', 'props' => ['a' => "</script>& \u{2028} \u{2029}"]],
        'script' => '<script type="application/json" id="veneer-state">{"url":"/","props":{"a":"\\u003c/script\\u003e\\u0026 \\u2028 \\u2029"}}</script>',
    ],
    'HTML in the url and in the props' => [
        'state' => [
            'url' => '/posts/1?tab=comments&sort=new',
            'props' => ['comment' => '<!-- <script>alert(1)</script> -->', 'html' => '<b>&amp;</b>'],
        ],
        'script' => '<script type="application/json" id="veneer-state">{"url":"/posts/1?tab=comments\\u0026sort=new","props":{"comment":"\\u003c!-- \\u003cscript\\u003ealert(1)\\u003c/script\\u003e --\\u003e","html":"\\u003cb\\u003e\\u0026amp;\\u003c/b\\u003e"}}</script>',
    ],
    'each JSON type' => [
        'state' => [
            'url' => '/types',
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
        ],
        'script' => '<script type="application/json" id="veneer-state">{"url":"/types","props":{"string":"text","zero":0,"negative":-42,"large":9007199254740991,"yes":true,"no":false,"none":null,"list":[1,"two",[3],{"four":4}],"empty_list":[],"empty_object":{},"nested":{"a":{"b":{"c":"d"}}}}}</script>',
    ],
    'escapes and Unicode' => [
        'state' => [
            'url' => '/caf%C3%A9',
            'props' => [
                'quote' => '"q"',
                'backslash' => 'a\\b',
                'slash' => 'a/b',
                'controls' => "\u{0}\u{1}\u{8}\t\n\u{b}\u{c}\r\u{1f}",
                'delete' => "\u{7f}",
                'accents' => "caf\u{e9}",
                'cjk' => "\u{65e5}\u{672c}\u{8a9e}",
                'emoji' => "\u{1f600}",
                'separators' => "a\u{2028}b\u{2029}c",
            ],
        ],
        'script' => "<script type=\"application/json\" id=\"veneer-state\">{\"url\":\"/caf%C3%A9\",\"props\":{\"quote\":\"\\\"q\\\"\",\"backslash\":\"a\\\\b\",\"slash\":\"a/b\",\"controls\":\"\\u0000\\u0001\\b\\t\\n\\u000b\\f\\r\\u001f\",\"delete\":\"\u{7F}\",\"accents\":\"caf\u{E9}\",\"cjk\":\"\u{65E5}\u{672C}\u{8A9E}\",\"emoji\":\"\u{1F600}\",\"separators\":\"a\\u2028b\\u2029c\"}}</script>",
    ],
    'a state object, as the sidecar sends it' => [
        'state' => json_decode('{"url":"/posts/3","props":{"post":{"title":"From Rails"}}}'),
        'script' => '<script type="application/json" id="veneer-state">{"url":"/posts/3","props":{"post":{"title":"From Rails"}}}</script>',
    ],
    'no props' => [
        'state' => ['url' => '/', 'props' => new stdClass],
        'script' => '<script type="application/json" id="veneer-state">{"url":"/","props":{}}</script>',
    ],
    'django: a prop that tries to end the tag' => [
        'state' => ['url' => '/', 'props' => ['a' => '</script>& ']],
        'script' => '<script type="application/json" id="veneer-state">{"url":"/","props":{"a":"\\u003c/script\\u003e\\u0026 "}}</script>',
    ],
    'django: a post' => [
        'state' => [
            'url' => '/posts/1?tab=comments',
            'props' => ['post' => ['id' => 1, 'title' => 'Hello', 'tags' => ['a', 'b'], 'draft' => false, 'author' => null]],
        ],
        'script' => '<script type="application/json" id="veneer-state">{"url":"/posts/1?tab=comments","props":{"post":{"id":1,"title":"Hello","tags":["a","b"],"draft":false,"author":null}}}</script>',
    ],
    'django: unsafe and non-ASCII characters' => [
        'state' => [
            'url' => '/x',
            'props' => [
                's' => '<!-- a > b && c -->',
                'u' => "\u{2028}\u{2029}",
                'e' => "caf\u{e9} \u{65e5}\u{672c} \u{1f600}",
                'q' => "\"quote\" \\ back\nline\ttab",
                'ctl' => "\u{1}\u{1f}\u{7f}",
            ],
        ],
        'script' => "<script type=\"application/json\" id=\"veneer-state\">{\"url\":\"/x\",\"props\":{\"s\":\"\\u003c!-- a \\u003e b \\u0026\\u0026 c --\\u003e\",\"u\":\"\\u2028\\u2029\",\"e\":\"caf\u{E9} \u{65E5}\u{672C} \u{1F600}\",\"q\":\"\\\"quote\\\" \\\\ back\\nline\\ttab\",\"ctl\":\"\\u0001\\u001f\u{7F}\"}}</script>",
    ],
    'django: integers, booleans, null and nested values' => [
        'state' => [
            'url' => '/n',
            'props' => [
                'n' => [0, -1, 42, 1234567890],
                'b' => [true, false],
                'z' => null,
                'nested' => ['a' => [['b' => ['c' => []]]], 'd' => new stdClass],
            ],
        ],
        'script' => '<script type="application/json" id="veneer-state">{"url":"/n","props":{"n":[0,-1,42,1234567890],"b":[true,false],"z":null,"nested":{"a":[{"b":{"c":[]}}],"d":{}}}}</script>',
    ],
    'floats, in the form of JavaScript' => [
        'state' => [
            'url' => '/f',
            'props' => [
                'one' => 1.0,
                'half' => 0.5,
                'sum' => 0.1 + 0.2,
                'negative_zero' => -0.0,
                'wide' => 1e20,
                'big' => 1e21,
                'edge' => 1e-6,
                'small' => 1e-7,
                'max' => PHP_FLOAT_MAX,
                'min' => 5e-324,
            ],
        ],
        'script' => '<script type="application/json" id="veneer-state">{"url":"/f","props":{"one":1,"half":0.5,"sum":0.30000000000000004,"negative_zero":0,"wide":100000000000000000000,"big":1e+21,"edge":0.000001,"small":1e-7,"max":1.7976931348623157e+308,"min":5e-324}}</script>',
    ],
    'integer keys first, as in JavaScript' => [
        'state' => [
            'url' => '/k',
            'props' => [
                'b' => 1,
                '2' => 'two',
                'a' => ['10' => 'x', '1' => 'y', 'z' => 0],
                '-1' => 'minus one',
                '4294967295' => 'not an index',
                '4294967294' => 'the last index',
                '01' => 'a leading zero',
                '0' => 'zero',
            ],
        ],
        'script' => '<script type="application/json" id="veneer-state">{"url":"/k","props":{"0":"zero","2":"two","4294967294":"the last index","b":1,"a":{"1":"y","10":"x","z":0},"-1":"minus one","4294967295":"not an index","01":"a leading zero"}}</script>',
    ],
];
