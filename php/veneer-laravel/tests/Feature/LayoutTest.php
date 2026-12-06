<?php

declare(strict_types=1);

// The view "veneer::page" of the package gives the same bytes as Markup::pageHtml() (and thus
// pageHtml() of @veneer-ts/ssr) for the same page and the same options of the config.

use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Veneer\Laravel\Markup;

/** Sets the options of a fixture case (the keys of PageHtmlOptions) in the config. */
function configurePage(array|object $options): void
{
    $options = (array) $options;
    config([
        'veneer.assets' => (array) ($options['assets'] ?? []),
        'veneer.lang' => $options['lang'] ?? null,
        'veneer.root_id' => $options['rootId'] ?? null,
    ]);
}

/** Renders the page of a case through the route /posts/1 and the fake sidecar. */
function renderPage(array|object $page): string
{
    sidecar(['/render' => Http::response(json_encode(['status' => 200, 'headers' => (object) [], ...(array) $page]))]);

    return test()->get('/posts/1')->assertOk()->getContent();
}

it('renders the document of pageHtml() for a page with head HTML', function () {
    $case = (require __DIR__.'/../Fixtures/page-html.php')['a page of the sidecar with a module script'];
    configurePage($case['options']);

    expect(renderPage($case['page']))->toBe($case['html']);
});

it('renders the document of pageHtml() for each case', function (array $page, array $options, string $html) {
    configurePage($options);

    expect(renderPage($page))->toBe($html);
})->with(fixtureCases('page-html', ['page', 'options', 'html']));

it('renders the document of pageHtml() for each shared case of @veneer-ts/ssr', function (object $page, object $options, string $html) {
    configurePage($options);

    expect(renderPage($page))->toBe($html);
})->with(sharedPageCases());

it('renders the document of fallbackPageHtml() when the sidecar is not available', function (array $page, array $options) {
    Log::spy();
    configurePage($options);
    sidecar(['/render' => failedConnection()]);

    $state = ['url' => '/posts/1', 'props' => ['post' => ['title' => 'From Laravel', 'tags' => ['a', 'b']]]];
    $options = (array) $options;
    expect($this->get('/posts/1')->assertOk()->getContent())
        ->toBe(Markup::fallbackPageHtml($state, $options['assets'] ?? [], $options['lang'] ?? null, $options['rootId'] ?? null));
})->with(fixtureCases('page-html', ['page', 'options']));
