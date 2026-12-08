<?php

declare(strict_types=1);

// The props-only answer of Veneer::render() against the shared cases of @veneer-ts/ssr
// (packages/ssr/tests/fixtures/props-answers.json): each case goes through the real stack of
// Laravel, with Http::fake as the sidecar. A props-only answer sends no request to the sidecar.

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Route;
use Veneer\Laravel\Facades\Veneer;
use Veneer\Laravel\Functions\Form;

/** The render result of the sidecar for /posts/1. */
function propsCasePage(): array
{
    return [
        'status' => 200,
        'head' => '<title>Hello</title>',
        'body' => '<main>Hello</main>',
        'headers' => ['x-rendered-by' => 'veneer'],
        'state' => ['url' => '/posts/1', 'props' => ['post' => ['title' => 'Hello']]],
    ];
}

/** Gives the route /posts/{id} the props and the status of a case, in the "web" group when $web is true. */
function propsCaseRoute(object $props, int $status, bool $web): void
{
    $route = Route::get('/posts/{id}', fn (Request $request) => Veneer::render($request, $props, status: $status));
    if ($web) {
        $route->middleware('web');
    }
}

/** The accept cases of props-answers.json. */
function acceptCases(): array
{
    $cases = [];
    foreach (sharedFixture('props-answers.json')->accept as $case) {
        $cases[json_encode($case->accept ?? null)] = [$case->accept ?? null, $case->props];
    }

    return $cases;
}

/** The answers cases of props-answers.json. */
function answerCases(): array
{
    $cases = [];
    foreach (sharedFixture('props-answers.json')->answers as $case) {
        $cases[$case->name] = [$case];
    }

    return $cases;
}

beforeEach(function () {
    sidecar(['/render' => Http::response(propsCasePage())]);
});

it('gives the props-only answer or the page for each accept case', function (?string $accept, bool $props) {
    propsCaseRoute((object) ['post' => (object) ['title' => 'Hello']], 200, false);

    // shortcut: without an Accept header, the test request of Symfony sends its default Accept
    // (text/html, ...). The answer is the page for both.
    $response = $this->get('/posts/1', $accept === null ? [] : ['Accept' => $accept]);

    $response->assertOk()->assertHeader('Vary', 'Accept');
    if ($props) {
        expect($response->getContent())->toBe('{"url":"/posts/1","props":{"post":{"title":"Hello"}}}')
            ->and($response->headers->get('Content-Type'))->toBe('application/json');
        Http::assertNothingSent();
    } else {
        expect($response->getContent())->toContain('<main>Hello</main>')
            ->and($response->headers->get('Content-Type'))->toBe('text/html; charset=utf-8');
        Http::assertSentCount(1);
    }
})->with(fn () => acceptCases());

it('answers each shared answers case', function (object $case) {
    $csrf = $case->state->csrf ?? null;
    propsCaseRoute($case->state->props, $case->status, $csrf !== null);
    $test = $csrf === null ? $this : $this->withSession(['_token' => $csrf]);
    // The form state comes from the veneer-form cookie of the request.
    $form = $case->state->form ?? null;
    if ($form !== null) {
        $setCookie = Form::cookie($form->name, (array) $form->error, $form->values, false);
        $test = $test->withHeader('Cookie', explode('; ', $setCookie)[0]);
    }

    $response = $test->get($case->state->url, ['Accept' => sharedFixture('props-answers.json')->mediaType]);

    // The CSRF field of Laravel is "_token", not the field of the fixture.
    expect($response->getStatusCode())->toBe($case->status)
        ->and($response->getContent())->toBe(str_replace('"csrfField":"authenticity_token"', '"csrfField":"_token"', $case->body))
        ->and($response->headers->get('Content-Type'))->toBe('application/json')
        // Symfony adds "private" to a Cache-Control with no public or private directive.
        ->and($response->headers->get('Cache-Control'))->toBe('no-store, private')
        ->and($response->headers->get('Vary'))->toBe('Accept');
    $deleted = collect($response->headers->getCookies())->first(fn ($cookie) => $cookie->getName() === Form::COOKIE);
    expect($deleted?->isCleared() ?? false)->toBe($form !== null);
    Http::assertNothingSent();
})->with(fn () => answerCases());

it('gives the props-only answer when the sidecar is not available and the fallback is on', function () {
    config(['veneer.fallback' => true]);
    sidecar(['/render' => failedConnection()]);
    propsCaseRoute((object) ['n' => 1], 200, false);

    $response = $this->get('/posts/1', ['Accept' => 'application/vnd.veneer.props+json']);

    expect($response->getContent())->toBe('{"url":"/posts/1","props":{"n":1}}');
    Http::assertNothingSent();
});

it('adds Vary: Accept to the page of the fallback', function () {
    config(['veneer.fallback' => true]);
    sidecar(['/render' => failedConnection()]);
    propsCaseRoute((object) ['n' => 1], 200, false);

    $this->get('/posts/1')->assertOk()->assertHeader('Vary', 'Accept');
});
