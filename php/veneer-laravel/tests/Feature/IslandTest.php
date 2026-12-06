<?php

declare(strict_types=1);

// The islands through the routes and the Blade views of the workbench app, with Http::fake as
// the sidecar: the Blade directive @veneerIsland and Veneer::island().

use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\View\ViewException;
use Veneer\Laravel\RenderError;
use Veneer\Laravel\Unavailable;

const ISLAND_PROPS_SCRIPT = '<script type="application/json" data-veneer-props>{"post":{"title":"From Laravel","tags":["a","b"]}}</script>';

/** The markup that the sidecar sends. */
const ISLAND_MARKUP = '<div data-veneer-island="PostCard">'.ISLAND_PROPS_SCRIPT.'<div data-veneer-root><article><h1>From Laravel</h1></article></div></div>';

/** The markup of the fallback: the same props, and an empty body. */
const ISLAND_FALLBACK = '<div data-veneer-island="PostCard">'.ISLAND_PROPS_SCRIPT.'<div data-veneer-root></div></div>';

/** Expects one warning of the fallback of the island PostCard in the log. */
function expectIslandFallbackWarning(): void
{
    Log::shouldHaveReceived('warning')->once()->with(Mockery::on(
        fn (string $message) => str_starts_with($message, 'veneer: the sidecar is not available (')
            && str_ends_with($message, '). The island PostCard renders in the browser only.'),
    ));
}

/** The exception of a view, and the exception in it. */
function viewError(Closure $get, string $class): Throwable
{
    try {
        $get();
    } catch (ViewException $error) {
        expect($error->getPrevious())->toBeInstanceOf($class);

        return $error->getPrevious();
    }

    throw new RuntimeException('the view did not throw');
}

beforeEach(function () {
    Log::spy();
});

it('writes the markup of the sidecar into the view', function () {
    sidecar(['/island' => Http::response(['status' => 200, 'html' => ISLAND_MARKUP])]);

    $response = $this->get('/islands/show');

    $response->assertOk();
    expect($response->getContent())->toBe('<main>'.ISLAND_MARKUP."</main>\n");
});

it('sends the name, the props and the forwarded headers', function () {
    sidecar(['/island' => Http::response(['status' => 200, 'html' => ISLAND_MARKUP])]);

    $this->get('/islands/show', ['Accept-Language' => 'fr-CA', 'Cookie' => 'session=secret', 'Authorization' => 'Bearer x']);

    expect(lastRequest()->url())->toBe('http://sidecar.test:4300/island')
        ->and(lastRequest()->body())->toBe('{"name":"PostCard","props":{"post":{"title":"From Laravel","tags":["a","b"]}},"headers":{"accept-language":"fr-CA"}}');
});

it('sends the headers of the config', function () {
    config(['veneer.forward_headers' => ['X-Request-Id']]);
    sidecar(['/island' => Http::response(['status' => 200, 'html' => ISLAND_MARKUP])]);

    $this->get('/islands/show', ['Accept-Language' => 'fr-CA', 'X-Request-Id' => 'abc']);

    expect(lastRequest()->body())->toEndWith('"headers":{"x-request-id":"abc"}}');
});

it('converts the props of an Arrayable or JsonSerializable object', function () {
    sidecar(['/island' => Http::response(['status' => 200, 'html' => ISLAND_MARKUP])]);

    $this->get('/islands/presented');

    expect(lastRequest()->body())->toContain('"props":{"post":{"title":"Shown","presented":true}}');
});

it('renders an island with Veneer::island() in PHP code', function () {
    sidecar(['/island' => Http::response(['status' => 200, 'html' => ISLAND_MARKUP])]);

    expect($this->get('/islands/facade')->getContent())->toBe(ISLAND_MARKUP);
});

it('raises a render error on 400', function () {
    sidecar(['/island' => Http::response(['error' => 'props must be an object'], 400)]);

    $error = viewError(fn () => $this->withoutExceptionHandling()->get('/islands/show'), RenderError::class);

    expect($error->getMessage())->toBe('props must be an object');
});

it('raises a render error for an unknown island', function () {
    sidecar(['/island' => Http::response(['error' => 'no island Nope'], 404)]);

    $error = viewError(fn () => $this->withoutExceptionHandling()->get('/islands/unknown'), RenderError::class);

    expect($error->getMessage())->toBe('no island Nope')->and($error->status)->toBe(404);
});

it('writes the markup of the fallback when the sidecar is not available', function (mixed $answer) {
    sidecar(['/island' => $answer]);

    $response = $this->get('/islands/show');

    $response->assertOk();
    expect($response->getContent())->toBe('<main>'.ISLAND_FALLBACK."</main>\n");
    expectIslandFallbackWarning();
})->with([
    '500' => [fn () => Http::response(['error' => 'the render failed'], 500)],
    'a failed connection' => [fn () => failedConnection()],
    'a timeout' => [fn () => failedConnection('cURL error 28: Operation timed out after 500 milliseconds')],
]);

it('raises unavailable when the fallback is off', function () {
    config(['veneer.fallback' => false]);
    sidecar(['/island' => failedConnection()]);

    viewError(fn () => $this->withoutExceptionHandling()->get('/islands/show'), Unavailable::class);
});

it('refuses a bad name or props that are not an object, and sends no request', function (string $path, string $message) {
    sidecar([]);

    $error = viewError(fn () => $this->withoutExceptionHandling()->get($path), InvalidArgumentException::class);

    expect($error->getMessage())->toContain($message);
    Http::assertNothingSent();
})->with([
    'a bad name' => ['/islands/bad-name', 'The name is "Post Card".'],
    'props that are a list' => ['/islands/bad-props', 'the props of an island must be a JSON object'],
]);

it('refuses a bad name also when the sidecar is not available', function () {
    sidecar(['/island' => failedConnection()]);

    viewError(fn () => $this->withoutExceptionHandling()->get('/islands/bad-name'), InvalidArgumentException::class);
    Http::assertNothingSent();
});
