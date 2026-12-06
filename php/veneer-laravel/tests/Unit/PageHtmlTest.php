<?php

declare(strict_types=1);

// Markup::pageHtml() and Markup::fallbackPageHtml(): the bytes of pageHtml() and
// fallbackPageHtml() of @veneer-ts/ssr. The expected documents are in
// tests/Fixtures/page-html.php, and in the shared cases of @veneer-ts/ssr
// (packages/ssr/tests/fixtures/page-html.json).

use Veneer\Laravel\Markup;
use Veneer\Laravel\Result;
use Veneer\Laravel\Veneer;

/** The document of Markup::pageHtml() for the options of a case (the keys of PageHtmlOptions). */
function pageHtmlOf(array|object $page, array|object $options): string
{
    $options = (array) $options;

    return Markup::pageHtml($page, (array) ($options['assets'] ?? []), $options['lang'] ?? null, $options['rootId'] ?? null);
}

it('writes the bytes of pageHtml() of @veneer-ts/ssr', function (array $page, array $options, string $html) {
    expect(pageHtmlOf($page, $options))->toBe($html);
})->with(fixtureCases('page-html', ['page', 'options', 'html']));

it('writes the bytes of the shared cases of @veneer-ts/ssr', function (object $page, object $options, string $html) {
    expect(pageHtmlOf($page, $options))->toBe($html);
})->with(sharedPageCases());

it('writes the state script of stateScript() in the body', function (array|object $state, string $script) {
    $html = Markup::pageHtml(['head' => '', 'body' => '', 'state' => $state]);

    expect($html)->toContain("  <body>{$script}</body>\n");
})->with(fixtureCases('state-scripts', ['state', 'script']));

it('takes a Result of the sidecar as the page', function () {
    $case = (require __DIR__.'/../Fixtures/page-html.php')['a page of the sidecar with a module script'];
    $result = Result::fromJson(json_decode(json_encode(['status' => 200, 'headers' => (object) [], ...$case['page']])));

    expect(Markup::pageHtml($result, $case['options']['assets']))->toBe($case['html']);
});

it('writes the page for the browser only', function () {
    $case = (require __DIR__.'/../Fixtures/page-html.php')['the fallback with no options'];

    expect(Markup::fallbackPageHtml($case['page']['state']))->toBe($case['html']);
});

it('gives the fallback page the options of the document', function () {
    $options = [['scripts' => ['/app.js']], 'en', 'app'];
    $state = ['url' => '/', 'props' => []];

    expect(Markup::fallbackPageHtml($state, ...$options))
        ->toBe(Markup::pageHtml(['head' => '', 'body' => '', 'state' => $state], ...$options));
});

it('takes the options of the config in Veneer::pageHtml() and Veneer::fallbackPageHtml()', function () {
    $case = (require __DIR__.'/../Fixtures/page-html.php')['Unicode, two style sheets, HTML for the head and the body, lang and root_id'];
    config(['veneer.assets' => $case['options']['assets'], 'veneer.lang' => 'fr', 'veneer.root_id' => 'app']);
    $veneer = app(Veneer::class);
    $state = $case['page']['state'];

    expect($veneer->pageHtml($case['page']))->toBe($case['html'])
        ->and($veneer->fallbackPageHtml($state))->toBe(Markup::fallbackPageHtml($state, $case['options']['assets'], 'fr', 'app'));
});

it('refuses assets that do not keep the form', function (array $assets, string $message) {
    expect(fn () => Markup::pageHtml(['head' => '', 'body' => '', 'state' => ['url' => '/', 'props' => []]], $assets))
        ->toThrow(InvalidArgumentException::class, $message);
})->with([
    'an unknown key' => [['script' => ['/app.js']], 'the assets have no key "script". The keys are styles, scripts, head, body.'],
    'scripts that are a string' => [['scripts' => '/app.js'], 'assets.scripts must be a list of strings'],
    'styles with a number' => [['styles' => [1]], 'assets.styles must be a list of strings'],
    'styles with keys' => [['styles' => ['a' => '/a.css']], 'assets.styles must be a list of strings'],
    'head that is a list' => [['head' => ['<base>']], 'assets.head must be a string'],
    'body that is null' => [['body' => null], 'assets.body must be a string'],
]);

it('refuses a page with no head, body or state', function (array $page) {
    expect(fn () => Markup::pageHtml($page))->toThrow(InvalidArgumentException::class, 'the page must have');
})->with([
    'no head' => [['body' => '', 'state' => ['url' => '/', 'props' => []]]],
    'a body that is not a string' => [['head' => '', 'body' => 1, 'state' => ['url' => '/', 'props' => []]]],
    'no state' => [['head' => '', 'body' => '']],
]);
