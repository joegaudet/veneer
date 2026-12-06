<?php

declare(strict_types=1);

// The page render through the routes of the workbench app (workbench/app), with Http::fake as the
// sidecar: Veneer::render(), the response macro veneer(), the view, the redirect and the fallback.

use Illuminate\Http\Client\Request as ClientRequest;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Veneer\Laravel\Markup;
use Veneer\Laravel\RenderError;
use Veneer\Laravel\Unavailable;
use Veneer\Laravel\UnsafeRedirect;
use Veneer\Laravel\Veneer;

const PAGE_PROPS = ['post' => ['title' => 'From Laravel', 'tags' => ['a', 'b']]];

const PAGE_STATE = '<script type="application/json" id="veneer-state">'
    .'{"url":"/posts/1?tab=comments","props":{"post":{"title":"From Laravel","tags":["a","b"]}}}</script>';

/** The render result of the sidecar for /posts/1?tab=comments. $fields replace the default fields. */
function page(array $fields = []): array
{
    return [
        'status' => 200,
        'head' => '<title>From Laravel</title>',
        'body' => '<main><h1>From Laravel</h1></main>',
        'headers' => ['x-rendered-by' => 'veneer'],
        'state' => ['url' => '/posts/1?tab=comments', 'props' => PAGE_PROPS],
        ...$fields,
    ];
}

/** A redirect of the app to the location. */
function redirectPage(string $location): array
{
    return page(['status' => 302, 'body' => '', 'headers' => ['location' => $location]]);
}

/** Expects one warning of the fallback of a page in the log. */
function expectPageFallbackWarning(): void
{
    Log::shouldHaveReceived('warning')->once()->with(Mockery::on(
        fn (string $message) => str_starts_with($message, 'veneer: the sidecar is not available (')
            && str_ends_with($message, '). The page renders in the browser only.'),
    ));
}

beforeEach(function () {
    Log::spy();
});

it('renders the page of the sidecar in the view of the package', function () {
    sidecar(['/render' => Http::response(page())]);

    $response = $this->get('/posts/1?tab=comments');

    $response->assertOk()->assertHeader('Content-Type', 'text/html; charset=utf-8');
    expect($response->getContent())
        ->toStartWith("<!DOCTYPE html>\n<html>")
        ->toMatch('#<head>.*<title>From Laravel</title>.*</head>#s')
        ->toContain('<body><main><h1>From Laravel</h1></main>'.PAGE_STATE.'</body>');
});

it('writes the asset tags of the config in the head', function () {
    config(['veneer.assets' => ['styles' => ['/build/app.css'], 'scripts' => ['/build/app.js']]]);
    sidecar(['/render' => Http::response(page())]);

    expect($this->get('/posts/1?tab=comments')->getContent())->toContain(
        "    <title>From Laravel</title>\n    <link rel=\"stylesheet\" href=\"/build/app.css\">\n    <script type=\"module\" src=\"/build/app.js\"></script>\n  </head>"
    );
});

it('refuses assets in the config that do not keep the form', function () {
    config(['veneer.assets' => ['script' => ['/build/app.js']]]);
    sidecar(['/render' => Http::response(page())]);

    expect(fn () => $this->withoutExceptionHandling()->get('/posts/1'))
        ->toThrow(InvalidArgumentException::class, 'the assets have no key "script"');
});

it('adds the headers of the sidecar to the response', function () {
    sidecar(['/render' => Http::response(page())]);

    $this->get('/posts/1?tab=comments')->assertHeader('x-rendered-by', 'veneer');
});

it('sends the path, the forwarded headers and the props', function () {
    sidecar(['/render' => Http::response(page())]);

    $this->get('/posts/1?tab=comments', ['Accept-Language' => 'fr-CA', 'Cookie' => 'session=secret', 'Authorization' => 'Bearer x']);

    expect(lastRequest()->body())->toBe(
        '{"url":"/posts/1?tab=comments","headers":{"accept-language":"fr-CA"},"props":{"post":{"title":"From Laravel","tags":["a","b"]}}}'
    );
});

it('does not send a header of the config that the request does not have', function () {
    config(['veneer.forward_headers' => ['accept-language', 'x-request-id']]);
    sidecar(['/render' => Http::response(page())]);

    $this->get('/posts/1', ['Accept-Language' => 'fr-CA']);

    expect(lastRequest()->body())->toContain('"headers":{"accept-language":"fr-CA"}');
});

it('sends the headers of the config, with names in lower case', function () {
    config(['veneer.forward_headers' => ['X-Request-Id']]);
    sidecar(['/render' => Http::response(page())]);

    $this->get('/posts/1', ['Accept-Language' => 'fr-CA', 'X-Request-Id' => 'abc']);

    expect(lastRequest()->body())->toContain('"headers":{"x-request-id":"abc"}');
});

it('converts the props of an Arrayable or JsonSerializable object', function () {
    sidecar(['/render' => Http::response(page())]);

    $this->get('/presented');

    expect(lastRequest()->body())->toContain('"props":{"post":{"title":"Shown","presented":true}}');
});

it('refuses props that are not a JSON object, and sends no request', function () {
    sidecar([]);

    expect(fn () => $this->withoutExceptionHandling()->get('/invalid'))
        ->toThrow(InvalidArgumentException::class, 'the props of a page must be a JSON object');
    Http::assertNothingSent();
});

it('redirects to the location of the sidecar', function () {
    sidecar(['/render' => Http::response(redirectPage('/posts/2'))]);

    $this->get('/posts/1')->assertStatus(302)->assertRedirect('http://localhost/posts/2');
});

it('refuses a redirect to a location that is not a path on this site', function (string $location) {
    sidecar(['/render' => Http::response(redirectPage($location))]);

    expect(fn () => $this->withoutExceptionHandling()->get('/posts/1'))->toThrow(UnsafeRedirect::class);
})->with(['https://evil.example/x', '//evil.example/x', '/\\evil.example', 'evil.example', '/a b', "/a\nb", '']);

it('keeps the status of the sidecar', function () {
    $state = ['url' => '/posts/1', 'props' => PAGE_PROPS];
    sidecar(['/render' => Http::response(page(['status' => 404, 'head' => '', 'body' => '', 'state' => $state]))]);

    $response = $this->get('/posts/1');

    $response->assertNotFound();
    expect($response->getContent())->toContain('<body>'.Markup::stateScript($state)->toHtml().'</body>');
});

it('takes the status of the argument', function () {
    sidecar(['/render' => Http::response(page())]);

    $response = $this->get('/form');

    $response->assertStatus(422);
    expect($response->getContent())->toContain('<main><h1>From Laravel</h1></main>');
});

it('renders the page for the browser when the connection fails', function () {
    sidecar(['/render' => failedConnection()]);

    $response = $this->get('/posts/1?tab=comments');

    $response->assertOk()->assertHeader('Content-Type', 'text/html; charset=utf-8');
    expect($response->getContent())->toContain('<body>'.PAGE_STATE.'</body>')->not->toContain('<title>');
    expectPageFallbackWarning();
});

it('renders the page for the browser when the sidecar is not available', function (mixed $answer) {
    sidecar(['/render' => $answer]);

    $response = $this->get('/posts/1?tab=comments');

    $response->assertOk();
    expect($response->getContent())->toContain('<body>'.PAGE_STATE.'</body>');
    expectPageFallbackWarning();
})->with([
    '500' => [fn () => Http::response(['error' => 'the render failed'], 500)],
    'a body that is not JSON' => [fn () => Http::response('<html></html>')],
    'a result that does not keep the contract' => [fn () => Http::response(page(['status' => '200']))],
]);

it('writes empty props as an object in the page for the browser', function () {
    sidecar(['/render' => failedConnection()]);

    expect($this->get('/macro')->getContent())->toContain('{"url":"/macro","props":{}}');
});

it('keeps the status argument in the page for the browser', function () {
    sidecar(['/render' => failedConnection()]);

    $this->get('/form')->assertStatus(422);
});

it('raises unavailable when the fallback is off', function () {
    config(['veneer.fallback' => false]);
    sidecar(['/render' => failedConnection()]);

    expect(fn () => $this->withoutExceptionHandling()->get('/posts/1'))->toThrow(Unavailable::class);
    Log::shouldNotHaveReceived('warning');
});

it('raises a render error on 400, with no fallback', function () {
    sidecar(['/render' => Http::response(['error' => 'props must be an object'], 400)]);

    expect(fn () => $this->withoutExceptionHandling()->get('/posts/1'))->toThrow(RenderError::class, 'props must be an object');
    Log::shouldNotHaveReceived('warning');
});

it('raises a render error on 401, with no fallback', function () {
    config(['veneer.token' => 'feature-test-token-0123456789abcdef0123']);
    sidecar(['/render' => Http::response(['error' => 'unauthorized'], 401)]);

    expect(fn () => $this->withoutExceptionHandling()->get('/posts/1'))
        ->toThrow(RenderError::class, 'the sidecar answered 401: the token of the client is incorrect.');
    Log::shouldNotHaveReceived('warning');
});

it('does not write the token in the warning of the fallback', function () {
    config(['veneer.token' => 'feature-test-token-0123456789abcdef0123']);
    sidecar(['/render' => failedConnection()]);

    $this->get('/posts/1')->assertOk();

    expectPageFallbackWarning();
    Log::shouldHaveReceived('warning')->with(Mockery::on(fn (string $message) => ! str_contains($message, 'feature-test-token')));
});

it('gives the variables to a view of the app, with the data of the route', function () {
    sidecar(['/render' => Http::response(page())]);

    $content = $this->get('/custom')->getContent();

    expect($content)
        ->toContain('<head><title>From Laravel</title><script type="module" src="/build/app.js"></script></head>')
        ->toContain('<body><p class="user">Ana</p><div id="app"><main><h1>From Laravel</h1></main></div>'.PAGE_STATE.'</body>');
});

it('does not let the data replace the variables of Veneer', function () {
    sidecar(['/render' => Http::response(page())]);

    expect($this->get('/custom?replace=1')->getContent())
        ->toContain('<main><h1>From Laravel</h1></main>')->not->toContain('the data cannot replace this');
});

it('takes the view of the config', function () {
    config(['veneer.view' => 'custom']);
    sidecar(['/render' => Http::response(page())]);

    expect($this->get('/posts/1')->getContent())->toContain('<div id="app"><main><h1>From Laravel</h1></main></div>');
});

it('renders HTML for a request that asks for JSON', function () {
    sidecar(['/render' => Http::response(page())]);

    $this->getJson('/posts/1')->assertOk()->assertHeader('Content-Type', 'text/html; charset=utf-8');
});

it('renders with the response macro veneer() and its status', function () {
    sidecar(['/render' => Http::response(page())]);

    $this->get('/macro', ['Accept-Language' => 'en'])->assertStatus(201)->assertSee('<main><h1>From Laravel</h1></main>', false);
    expect(lastRequest()->body())->toBe('{"url":"/macro","headers":{"accept-language":"en"},"props":{}}');
});

it('refuses a request URL that is not a path on this site, and sends no request', function () {
    sidecar([]);
    $request = Request::create('/posts/1');
    $request->server->set('REQUEST_URI', '//evil.example/posts/1');

    expect(fn () => app(Veneer::class)->render($request))->toThrow(NotFoundHttpException::class);
    Http::assertNothingSent();
});

it('sends the request with the time limit of the config and with no proxy', function () {
    config(['veneer.timeout' => 7]);
    sidecar(['/render' => fn (ClientRequest $request, array $options) => Http::response(page([
        'head' => "<title>{$options['timeout']} {$options['connect_timeout']} [{$options['proxy']}]</title>",
    ]))]);

    expect($this->get('/posts/1')->getContent())->toContain('<title>7 7 []</title>');
});
