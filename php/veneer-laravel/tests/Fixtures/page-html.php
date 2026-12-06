<?php

declare(strict_types=1);

// The cases of the page document. Each case is a page (the head HTML, the body HTML and the
// state), the options of the document (assets, lang, rootId), and the document that pageHtml()
// of @veneer-ts/ssr makes for the same input. Markup::pageHtml() and the view "veneer::page"
// must give the same bytes. PageHtmlTest also reads the shared cases of @veneer-ts/ssr
// (packages/ssr/tests/fixtures/page-html.json).
//
// The cases of the core gem of Ruby (ruby/veneer-core/test/support/page_html_cases.rb) come
// first, then the cases of this package.
//
// To make the documents again, run `composer fixtures` (Node 24 and the built packages: pnpm
// build in the root of the monorepo). It prints each document as a PHP string. Copy it into this
// file.

return [
    'a page of the sidecar with a module script' => [
        'page' => [
            'head' => '<title>Hello</title>',
            'body' => '<main><h1>Hello</h1></main>',
            'state' => ['url' => '/posts/1', 'props' => ['post' => ['title' => 'Hello']]],
        ],
        'options' => ['assets' => ['scripts' => ['/assets/app.js']]],
        'html' => "<!DOCTYPE html>\n<html>\n  <head>\n    <meta charset=\"utf-8\">\n    <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n    <title>Hello</title>\n    <script type=\"module\" src=\"/assets/app.js\"></script>\n  </head>\n  <body><main><h1>Hello</h1></main><script type=\"application/json\" id=\"veneer-state\">{\"url\":\"/posts/1\",\"props\":{\"post\":{\"title\":\"Hello\"}}}</script></body>\n</html>\n",
    ],
    'the fallback with no options' => [
        'page' => [
            'head' => '',
            'body' => '',
            'state' => ['url' => '/posts/1?tab=comments', 'props' => ['post' => ['title' => 'Hello', 'tags' => ['a', 'b']]]],
        ],
        'options' => [],
        'html' => "<!DOCTYPE html>\n<html>\n  <head>\n    <meta charset=\"utf-8\">\n    <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n  </head>\n  <body><script type=\"application/json\" id=\"veneer-state\">{\"url\":\"/posts/1?tab=comments\",\"props\":{\"post\":{\"title\":\"Hello\",\"tags\":[\"a\",\"b\"]}}}</script></body>\n</html>\n",
    ],
    'props that try to close the script tag' => [
        'page' => ['head' => '', 'body' => '', 'state' => ['url' => '/', 'props' => ['a' => "</script>& \u{2028} \u{2029}"]]],
        'options' => [],
        'html' => "<!DOCTYPE html>\n<html>\n  <head>\n    <meta charset=\"utf-8\">\n    <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n  </head>\n  <body><script type=\"application/json\" id=\"veneer-state\">{\"url\":\"/\",\"props\":{\"a\":\"\\u003c/script\\u003e\\u0026 \\u2028 \\u2029\"}}</script></body>\n</html>\n",
    ],
    'Unicode, two style sheets, HTML for the head and the body, lang and root_id' => [
        'page' => [
            'head' => "<title>Caf\u{e9}</title><meta name=\"description\" content=\"\u{65e5}\u{672c}\u{8a9e}\">",
            'body' => "<main><p>caf\u{e9} \u{1f600}</p></main>",
            'state' => ['url' => '/caf%C3%A9', 'props' => ['name' => "caf\u{e9}", 'emoji' => "\u{1f600}"]],
        ],
        'options' => [
            'assets' => [
                'styles' => ['/assets/app.css', "/assets/caf\u{e9}.css"],
                'scripts' => ['/assets/app.js', '/assets/vendor.js?v=1&x=2'],
                'head' => '<link rel="icon" href="/favicon.ico">',
                'body' => '<script src="/legacy.js"></script>',
            ],
            'lang' => 'fr',
            'rootId' => 'app',
        ],
        'html' => "<!DOCTYPE html>\n<html lang=\"fr\">\n  <head>\n    <meta charset=\"utf-8\">\n    <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n    <title>Caf\u{E9}</title><meta name=\"description\" content=\"\u{65E5}\u{672C}\u{8A9E}\">\n    <link rel=\"stylesheet\" href=\"/assets/app.css\">\n    <link rel=\"stylesheet\" href=\"/assets/caf\u{E9}.css\">\n    <script type=\"module\" src=\"/assets/app.js\"></script>\n    <script type=\"module\" src=\"/assets/vendor.js?v=1&amp;x=2\"></script>\n    <link rel=\"icon\" href=\"/favicon.ico\">\n  </head>\n  <body><div id=\"app\"><main><p>caf\u{E9} \u{1F600}</p></main></div><script type=\"application/json\" id=\"veneer-state\">{\"url\":\"/caf%C3%A9\",\"props\":{\"name\":\"caf\u{E9}\",\"emoji\":\"\u{1F600}\"}}</script><script src=\"/legacy.js\"></script></body>\n</html>\n",
    ],
    'an empty lang and an empty root_id' => [
        'page' => ['head' => '', 'body' => '<p>x</p>', 'state' => ['url' => '/', 'props' => new stdClass]],
        'options' => ['lang' => '', 'rootId' => ''],
        'html' => "<!DOCTYPE html>\n<html lang=\"\">\n  <head>\n    <meta charset=\"utf-8\">\n    <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n  </head>\n  <body><div id=\"\"><p>x</p></div><script type=\"application/json\" id=\"veneer-state\">{\"url\":\"/\",\"props\":{}}</script></body>\n</html>\n",
    ],
    'an apostrophe and the escapes of the attributes' => [
        'page' => ['head' => '<title>A</title>', 'body' => '', 'state' => ['url' => '/', 'props' => ['n' => 1.0]]],
        'options' => [
            'assets' => ['styles' => ["/a.css?x='y'&z=\"<w>\""], 'scripts' => ["/b.js?q='1'"]],
            'lang' => "en'",
            'rootId' => "it's",
        ],
        'html' => "<!DOCTYPE html>\n<html lang=\"en'\">\n  <head>\n    <meta charset=\"utf-8\">\n    <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n    <title>A</title>\n    <link rel=\"stylesheet\" href=\"/a.css?x='y'&amp;z=&quot;&lt;w&gt;&quot;\">\n    <script type=\"module\" src=\"/b.js?q='1'\"></script>\n  </head>\n  <body><div id=\"it's\"></div><script type=\"application/json\" id=\"veneer-state\">{\"url\":\"/\",\"props\":{\"n\":1}}</script></body>\n</html>\n",
    ],
];
