<?php

declare(strict_types=1);

// The server function endpoint against the shared cases of @veneer-ts/ssr
// (packages/ssr/tests/fixtures/function-calls.json): each case of the hosts "all" and "csrf"
// goes through the real stack of Laravel (the "web" group, the session and the CSRF check of
// Laravel), and the status, the body bytes and the two headers must match. The functions are in
// workbench/routes/veneer.php.

use Illuminate\Foundation\Http\Middleware\ValidateCsrfToken;
use Illuminate\Foundation\Http\Middleware\VerifyCsrfToken;
use Illuminate\Support\Facades\Exceptions;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Route;
use Veneer\Laravel\Tests\TestCase;

const CSRF_TOKEN = 'the-csrf-token-of-the-session';

/** The CSRF check of Laravel, also in a test: Laravel skips it when the app runs unit tests. */
final class CsrfCheckInTests extends ValidateCsrfToken
{
    protected function runningUnitTests()
    {
        return false;
    }
}

beforeEach(function () {
    $this->app->bind(ValidateCsrfToken::class, CsrfCheckInTests::class);
    $this->app->bind(VerifyCsrfToken::class, CsrfCheckInTests::class);
});

/** Sends a request of a case through the app, with the CSRF token of the session. */
function sendCase(object $request): Illuminate\Testing\TestResponse
{
    $headers = [];
    foreach ((array) $request->headers as $name => $value) {
        if ($name !== 'host') {
            $headers[$name] = $value === '{csrf}' ? CSRF_TOKEN : $value;
        }
    }
    $body = isset($request->padTo) ? str_pad($request->body, $request->padTo, ' ') : $request->body;
    $server = test()->transformHeadersToServerVars($headers);
    // Without a content type, Symfony gives a POST the type of a form. The case has none.
    if (! array_key_exists('content-type', $headers)) {
        $server['CONTENT_TYPE'] = '';
    }

    return test()->withSession(['_token' => CSRF_TOKEN])
        ->call($request->method, 'http://'.$request->headers->host.$request->path, [], [], [], $server, $body);
}

/** The cases of function-calls.json for a host that checks the CSRF token. */
function csrfCallCases(): array
{
    $cases = [];
    foreach (sharedFixture('function-calls.json')->cases as $case) {
        if ($case->hosts !== 'origin') {
            $cases[$case->name] = [$case->request, $case->response];
        }
    }

    return $cases;
}

it('answers each shared case of a csrf host', function (object $request, object $response) {
    $answer = sendCase($request);

    expect($answer->getStatusCode())->toBe($response->status)
        ->and($answer->getContent())->toBe($response->body)
        ->and($answer->headers->get('Content-Type'))->toBe('application/json')
        ->and($answer->headers->get('Cache-Control'))->toBe('no-store, private');
})->with(fn () => csrfCallCases());

it('reports the exception of a function to the log, and the answer does not contain it', function () {
    Exceptions::fake();
    $case = collect(sharedFixture('function-calls.json')->cases)->firstWhere('name', 'an exception gives 500 with no detail');

    sendCase($case->request)->assertStatus(500);

    Exceptions::assertReported(fn (RuntimeException $error) => $error->getMessage() === 'secret: the password is hunter2');
});

it('accepts an Origin of the config "veneer.functions.allowed_origins"', function () {
    config(['veneer.functions.allowed_origins' => ['https://blog.example']]);
    $case = collect(sharedFixture('function-calls.json')->cases)->firstWhere('name', 'an Origin of a different site');
    $request = clone $case->request;
    $request->headers = (object) [...(array) $request->headers, 'origin' => 'https://blog.example'];

    sendCase($request)->assertStatus(200);
});

it('adds the route with the name veneer.function in the web group', function () {
    $route = Route::getRoutes()->getByName('veneer.function');

    expect($route->uri())->toBe('_veneer/fn/{name}')
        ->and($route->methods())->toBe(['POST'])
        ->and($route->gatherMiddleware())->toContain('web');
});

it('writes the manifest of the declared functions with the bytes of function-manifest.json', function () {
    $root = getenv('VENEER_ROOT') ?: dirname(__DIR__, 4);
    $expected = file_get_contents("{$root}/packages/ssr/tests/fixtures/function-manifest.json");
    $out = tempnam(sys_get_temp_dir(), 'veneer-manifest');

    $this->artisan('veneer:functions', ['--out' => $out])->assertExitCode(0);

    expect(file_get_contents($out))->toBe($expected)
        ->and(app(Veneer\Laravel\Veneer::class)->manifestJson())->toBe($expected);
    unlink($out);
});

it('puts the CSRF token of the session in the state script of a page', function () {
    Http::fake([TestCase::SIDECAR.'/render' => Http::response(['status' => 200, 'headers' => (object) [], 'head' => '', 'body' => '', 'state' => ['url' => '/web/posts/1', 'props' => []]])]);

    $html = test()->withSession(['_token' => CSRF_TOKEN])->get('/web/posts/1')->getContent();

    expect($html)->toContain('{"url":"/web/posts/1","props":{},"csrf":"'.CSRF_TOKEN.'"}');
});

it('puts the CSRF token in the state script of the fallback page', function () {
    Http::fake([TestCase::SIDECAR.'/render' => failedConnection()]);

    $html = test()->withSession(['_token' => CSRF_TOKEN])->get('/web/posts/1')->getContent();

    expect($html)->toContain('{"url":"/web/posts/1","props":{},"csrf":"'.CSRF_TOKEN.'"}');
});
