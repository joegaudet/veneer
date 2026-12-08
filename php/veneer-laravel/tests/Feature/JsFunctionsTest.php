<?php

declare(strict_types=1);

// A call of a "js" function: the host checks it, then forwards it to the render sidecar
// (POST /function). Each "host" case of packages/ssr/tests/fixtures/function-forward.json goes
// through the real stack of Laravel, as in FunctionsTest.php. The fake sidecar is Http::fake for
// an answer with a status and a body. A refused connection is a real port with no server, and a
// time limit is a real server that never answers: the client of Laravel then throws its own
// ConnectionException.

use Illuminate\Foundation\Http\Middleware\ValidateCsrfToken;
use Illuminate\Foundation\Http\Middleware\VerifyCsrfToken;
use Illuminate\Http\Request;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Veneer\Laravel\Facades\Veneer;
use Veneer\Laravel\Tests\TestCase;

/** The JS manifest of the fixture in a temporary file. */
function jsManifestFile(mixed $manifest = null): string
{
    $path = tempnam(sys_get_temp_dir(), 'veneer-js-manifest');
    file_put_contents($path, json_encode($manifest ?? sharedFixture('function-forward.json')->manifest, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES));

    return $path;
}

/** The log lines of the test. */
function logLines(): ArrayObject
{
    $lines = new ArrayObject;
    Event::listen(MessageLogged::class, fn (MessageLogged $event) => $lines->append($event->message));

    return $lines;
}

beforeEach(function () {
    $this->app->bind(ValidateCsrfToken::class, CsrfCheckInTests::class);
    $this->app->bind(VerifyCsrfToken::class, CsrfCheckInTests::class);
    $host = sharedFixture('function-forward.json')->host;
    config([
        'veneer.functions.js_manifest' => jsManifestFile(),
        'veneer.functions.timeout' => $host->hostTimeoutMs / 1000,
        // The render timeout is longer: the forward must use its own time limit.
        'veneer.timeout' => 5,
        'veneer.token' => $host->token,
    ]);
});

/** True when the JSON text has the value of $expected, with the same types. The key order can be different. */
function sameJson(string $text, mixed $expected): bool
{
    return json_encode(canonicalJson(json_decode($text, false))) === json_encode(canonicalJson($expected));
}

/** The "host" cases of function-forward.json. */
function forwardCases(): array
{
    $cases = [];
    foreach (sharedFixture('function-forward.json')->host->cases as $case) {
        $cases[$case->name] = [$case];
    }

    return $cases;
}

it('answers each host case of function-forward.json', function (object $case) {
    $token = sharedFixture('function-forward.json')->host->token;
    $answer = $case->sidecarAnswer ?? null;
    $server = null;
    if ($answer === 'refused') {
        config(['veneer.sidecar_url' => 'http://127.0.0.1:'.closedPort()]);
    } elseif ($answer === 'timeout') {
        [$server, $url] = silentServer();
        config(['veneer.sidecar_url' => $url]);
    } else {
        sidecar($answer === null ? [] : ['/function' => Http::response($answer->body, $answer->status)]);
    }
    Veneer::functionContext(fn (Request $request) => $case->context);
    $lines = logLines();

    $started = microtime(true);
    $response = sendCase($case->request);

    expect($response->getStatusCode())->toBe($case->response->status)
        ->and($response->getContent())->toBe($case->response->body)
        ->and($response->headers->get('Content-Type'))->toBe('application/json')
        ->and($response->headers->get('Cache-Control'))->toBe('no-store, private');
    if (is_object($answer) || $answer === null) {
        if ($case->sidecarRequest === null) {
            Http::assertNothingSent();
        } else {
            $sent = lastRequest();
            expect($sent->url())->toBe(TestCase::SIDECAR.'/function')
                ->and($sent->method())->toBe('POST')
                ->and($sent->header('Authorization'))->toBe(["Bearer {$token}"])
                ->and($sent->header('Content-Type'))->toBe(['application/json'])
                ->and(sameJson($sent->body(), $case->sidecarRequest))->toBeTrue();
        }
    }
    if ($server !== null) {
        // The request is still in the buffer of the connection that nobody read.
        $connection = stream_socket_accept($server, 1);
        stream_set_timeout($connection, 1);
        $raw = '';
        while (! str_contains($raw, "\r\n\r\n") || strlen(substr($raw, strpos($raw, "\r\n\r\n") + 4)) < (int) (preg_match('/content-length: (\d+)/i', $raw, $m) ? $m[1] : 0)) {
            $chunk = fread($connection, 8192);
            if ($chunk === '' || $chunk === false) {
                break;
            }
            $raw .= $chunk;
        }
        [$head, $body] = explode("\r\n\r\n", $raw, 2);
        expect($head)->toStartWith('POST /function HTTP/')
            ->and($head)->toContain("Authorization: Bearer {$token}")
            ->and(sameJson($body, $case->sidecarRequest))->toBeTrue()
            ->and(microtime(true) - $started)->toBeLessThan(1.5);
        fclose($connection);
        fclose($server);
    }
    // A host log line for each answer of the sidecar that does not go to the client.
    $relayed = is_object($answer) && $answer->status === $case->response->status && $answer->body === $case->response->body;
    expect(count($lines))->toBe($case->sidecarRequest !== null && ! $relayed ? 1 : 0);
    foreach ($lines as $line) {
        expect($line)->not->toContain($token);
    }
})->with(fn () => forwardCases());

/** The case of function-forward.json with this name. */
function forwardCase(string $name): object
{
    return collect(sharedFixture('function-forward.json')->host->cases)->firstWhere('name', $name);
}

it('sends the context {} when the app gives no context callback', function () {
    $case = forwardCase('a call that passes: the bytes of the sidecar go to the client');
    sidecar(['/function' => Http::response($case->sidecarAnswer->body, 200)]);

    sendCase($case->request)->assertStatus(200);

    expect(lastRequest()->body())->toBe('{"name":"echo-js","args":{"post-id":3,"text":"Hi"},"context":{}}');
});

it('gives the context callback the request, and accepts a model as the context', function () {
    $case = forwardCase('a call that passes: the bytes of the sidecar go to the client');
    sidecar(['/function' => Http::response($case->sidecarAnswer->body, 200)]);
    Veneer::functionContext(fn (Request $request) => collect(['path' => $request->path()]));

    sendCase($case->request)->assertStatus(200);

    expect(json_decode(lastRequest()->body())->context)->toEqual((object) ['path' => '_veneer/fn/echo-js']);
});

it('answers 500 failed and logs a context that is not a JSON object, with no request', function (mixed $value) {
    $case = forwardCase('a call that passes: the bytes of the sidecar go to the client');
    sidecar([]);
    Veneer::functionContext(fn () => $value instanceof Throwable ? throw $value : $value);
    $lines = logLines();

    sendCase($case->request)
        ->assertStatus(500)
        ->assertContent('{"ok":false,"error":{"kind":"failed"}}');

    Http::assertNothingSent();
    expect(count($lines))->toBe(1)
        ->and($lines[0])->toContain('echo-js');
})->with([
    'a list' => [[1, 2]],
    'a string' => ['ann'],
    'an exception' => [new RuntimeException('no user')],
]);

/** canonical() of packages/ssr/src/functions.ts: the keys of each object sorted, and `required` sorted. */
function canonicalJson(mixed $value, string $key = ''): mixed
{
    if (is_array($value)) {
        if ($key === 'required') {
            sort($value, SORT_STRING);
        }

        return array_map(fn (mixed $item) => canonicalJson($item), $value);
    }
    if (! $value instanceof stdClass) {
        return $value;
    }
    $entries = get_object_vars($value);
    ksort($entries, SORT_STRING);
    $out = new stdClass;
    foreach ($entries as $name => $child) {
        $out->{$name} = canonicalJson($child, (string) $name);
    }

    return $out;
}

/** The bytes of manifestJson() in Node: JSON.stringify(canonical(manifest), null, 2) and a newline. */
function nodeManifestJson(array $functions): string
{
    usort($functions, fn (object $a, object $b) => strcmp($a->name, $b->name));
    $manifest = canonicalJson((object) ['version' => 1, 'functions' => $functions]);
    $json = json_encode($manifest, JSON_THROW_ON_ERROR | JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);

    // JSON_PRETTY_PRINT indents with four spaces, and JSON.stringify(value, null, 2) with two.
    return preg_replace_callback('/^ +/m', fn (array $match) => str_repeat(' ', intdiv(strlen($match[0]), 2)), $json)."\n";
}

it('merges the functions of the JS manifest into the manifest that veneer:functions writes', function () {
    $hostFunctions = sharedFixture('function-manifest.json')->functions;
    $jsFunctions = sharedFixture('function-forward.json')->manifest->functions;
    $expected = nodeManifestJson([...$hostFunctions, ...$jsFunctions]);
    $out = tempnam(sys_get_temp_dir(), 'veneer-manifest');

    $this->artisan('veneer:functions', ['--out' => $out])->assertExitCode(0);

    expect(file_get_contents($out))->toBe($expected)
        ->and(nodeManifestJson($hostFunctions))->toBe(file_get_contents((getenv('VENEER_ROOT') ?: dirname(__DIR__, 4)).'/packages/ssr/tests/fixtures/function-manifest.json'));
    unlink($out);
});

it('refuses a JS function with the name of a host function', function () {
    $manifest = sharedFixture('function-forward.json')->manifest;
    $manifest->functions[0]->name = 'nothing';
    config(['veneer.functions.js_manifest' => $path = jsManifestFile($manifest)]);

    expect(fn () => (new \Veneer\Laravel\Veneer(app(), config()))->functions())
        ->toThrow(InvalidArgumentException::class, 'the server function nothing is in the JS manifest '.$path.' and in the host');
});

it('reads the JS manifest when the provider boots, and refuses a bad file', function () {
    config(['veneer.functions.js_manifest' => jsManifestFile(['version' => 2, 'functions' => []])]);
    $this->app->forgetInstance(\Veneer\Laravel\Veneer::class);

    // register() of a provider on an app that has booted also boots the provider.
    expect(fn () => $this->app->register(\Veneer\Laravel\VeneerServiceProvider::class, true))
        ->toThrow(InvalidArgumentException::class, 'version must be 1');
});

it('answers a form post with no JavaScript to a "js" function with a 303, and keeps the fields of a 422 of the sidecar', function () {
    sidecar(['/function' => Http::response('{"ok":false,"error":{"kind":"invalid","fields":{"text":["is taken"]}}}', 422)]);

    $answer = sendCase((object) [
        'method' => 'POST',
        'path' => '/_veneer/fn/echo-js',
        'headers' => (object) ['host' => 'app.test', 'origin' => 'http://app.test', 'content-type' => 'application/x-www-form-urlencoded'],
        'body' => '_token='.CSRF_TOKEN.'&_veneer_return=%2Fposts%2F3&text=Hi',
    ]);

    $cookie = collect($answer->headers->getCookies())->first(fn ($cookie) => $cookie->getName() === 'veneer-form');
    expect($answer->getStatusCode())->toBe(303)
        ->and($answer->headers->get('Location'))->toBe('/posts/3')
        ->and(base64_decode(strtr($cookie->getValue(), '-_', '+/')))
        ->toBe('{"name":"echo-js","error":{"kind":"invalid","fields":{"text":["is taken"]}},"values":{"text":"Hi"}}');
});
