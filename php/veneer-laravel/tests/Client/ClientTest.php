<?php

declare(strict_types=1);

// The client of the render sidecar, with Http::fake: the requests that it sends, the results
// that it reads and its errors. tests/Client/SocketTest.php has the tests with real sockets.

use GuzzleHttp\Exception\RequestException as GuzzleRequestException;
use GuzzleHttp\Promise\Create;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Veneer\Laravel\Client;
use Veneer\Laravel\RenderError;
use Veneer\Laravel\Result;
use Veneer\Laravel\Tests\TestCase;
use Veneer\Laravel\Unavailable;
use Veneer\Laravel\Veneer;
use Veneer\Laravel\VeneerException;

/** A render result of the sidecar. $fields replace the default fields. */
function renderResult(array $fields = []): array
{
    return [
        'status' => 200,
        'head' => '<title>Post 1</title>',
        'body' => '<main><h1>Post 1</h1></main>',
        'headers' => (object) [],
        'state' => ['url' => '/posts/1', 'props' => ['post' => ['title' => 'Post 1']]],
        ...$fields,
    ];
}

const ISLAND_HTML = '<div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>'
    .'{"post":{"title":"Post 1"}}</script><div data-veneer-root><article>Post 1</article></div></div>';

beforeEach(function () {
    $this->client = new Client(TestCase::SIDECAR, 0.5);
});

it('posts the render request as JSON', function () {
    sidecar(['/render' => Http::response(renderResult())]);

    $this->client->render('/posts/1?tab=comments', ['accept-language' => 'fr'], ['post' => ['title' => 'Post 1', 'tags' => ['a']]]);

    $request = lastRequest();
    expect($request->method())->toBe('POST')
        ->and($request->url())->toBe('http://sidecar.test:4300/render')
        ->and($request->header('Content-Type'))->toBe(['application/json'])
        ->and($request->header('Accept'))->toBe(['application/json'])
        ->and($request->body())->toBe('{"url":"/posts/1?tab=comments","headers":{"accept-language":"fr"},"props":{"post":{"title":"Post 1","tags":["a"]}}}');
});

it('sends empty headers and empty props as objects', function () {
    sidecar(['/render' => Http::response(renderResult())]);

    $this->client->render('/');

    expect(lastRequest()->body())->toBe('{"url":"/","headers":{},"props":{}}');
});

it('writes the props as JavaScript writes them', function () {
    sidecar(['/render' => Http::response(renderResult())]);

    $this->client->render('/', [], ['n' => 1.0, 'x' => 1e21, 'b' => 1, '2' => 'two']);

    expect(lastRequest()->body())->toBe('{"url":"/","headers":{},"props":{"2":"two","n":1,"x":1e+21,"b":1}}');
});

it('returns the result of the sidecar', function () {
    sidecar(['/render' => Http::response(renderResult(['headers' => ['X-Rendered-By' => 'veneer']]))]);

    $result = $this->client->render('/posts/1');

    expect($result)->toBeInstanceOf(Result::class)
        ->status->toBe(200)
        ->head->toBe('<title>Post 1</title>')
        ->body->toBe('<main><h1>Post 1</h1></main>')
        ->headers->toBe(['x-rendered-by' => 'veneer'])
        ->state->toEqual((object) ['url' => '/posts/1', 'props' => (object) ['post' => (object) ['title' => 'Post 1']]])
        ->and($result->isRedirect())->toBeFalse()
        ->and($result->location())->toBeNull();
});

it('keeps an empty object of the state as an object', function () {
    sidecar(['/render' => Http::response('{"status":200,"head":"","body":"","headers":{},"state":{"url":"/","props":{"a":{},"b":[]}}}')]);

    $state = $this->client->render('/')->state;

    expect($state->props->a)->toEqual(new stdClass)->and($state->props->b)->toBe([]);
});

it('returns a redirect', function () {
    sidecar(['/render' => Http::response(renderResult(['status' => 302, 'body' => '', 'headers' => ['location' => '/posts/2']]))]);

    $result = $this->client->render('/posts/old');

    expect($result->status)->toBe(302)
        ->and($result->isRedirect())->toBeTrue()
        ->and($result->location())->toBe('/posts/2');
});

it('keeps the status of the page', function () {
    sidecar(['/render' => Http::response(renderResult(['status' => 404, 'head' => '', 'body' => '']))]);

    $result = $this->client->render('/nothing');

    expect($result->status)->toBe(404)->and($result->isRedirect())->toBeFalse();
});

it('raises a render error with the message of the sidecar on 400', function () {
    $message = 'url must be a path on this site, for example "/posts/1"';
    sidecar(['/render' => Http::response(['error' => $message], 400)]);

    expect(fn () => $this->client->render('/'))
        ->toThrow(fn (RenderError $error) => expect($error->getMessage())->toBe($message)->and($error->status)->toBe(400));
});

it('raises a render error on 413', function () {
    sidecar(['/render' => Http::response(['error' => 'the body is too large'], 413)]);

    expect(fn () => $this->client->render('/'))
        ->toThrow(fn (RenderError $error) => expect($error->getMessage())->toBe('the body is too large')->and($error->status)->toBe(413));
});

it('names the status in a render error with no JSON body', function () {
    sidecar(['/render' => Http::response('no', 404, ['Content-Type' => 'text/plain'])]);

    expect(fn () => $this->client->render('/'))->toThrow(RenderError::class, 'the sidecar answered 404');
});

it('raises unavailable on 500', function () {
    sidecar(['/render' => Http::response(['error' => 'the render failed'], 500)]);

    expect(fn () => $this->client->render('/'))
        ->toThrow(fn (Unavailable $error) => expect($error->getMessage())->toBe('the sidecar answered 500: the render failed')->and($error->status)->toBe(500));
});

it('raises unavailable on a status that is not 200 or 4xx', function (int $status) {
    sidecar(['/render' => Http::response('', $status)]);

    expect(fn () => $this->client->render('/'))->toThrow(Unavailable::class, "the sidecar answered {$status}");
})->with([201, 204, 302, 503]);

it('raises unavailable when the connection fails', function () {
    sidecar(['/render' => failedConnection()]);

    expect(fn () => $this->client->render('/'))
        ->toThrow(Unavailable::class, 'the sidecar at http://sidecar.test:4300 is not available: cURL error 7');
});

it('raises unavailable when the answer stops before its end', function () {
    sidecar(['/render' => fn (Request $request) => Create::rejectionFor(
        new GuzzleRequestException('cURL error 18: transfer closed with 10 bytes remaining to read', $request->toPsrRequest())
    )]);

    expect(fn () => $this->client->render('/'))->toThrow(Unavailable::class, 'cURL error 18');
});

it('raises unavailable when the body is not JSON', function () {
    sidecar(['/render' => Http::response('<html></html>', 200, ['Content-Type' => 'text/html'])]);

    expect(fn () => $this->client->render('/'))->toThrow(Unavailable::class, 'the sidecar sent a body that is not JSON');
});

it('raises unavailable when the result does not keep the contract', function (mixed $answer, string $field) {
    sidecar(['/render' => Http::response(json_encode($answer))]);

    expect(fn () => $this->client->render('/'))
        ->toThrow(Unavailable::class, "the sidecar sent a result that does not keep the contract: {$field}");
})->with([
    'a list' => [[renderResult()], 'result'],
    'a status that is a string' => [renderResult(['status' => '200']), 'status'],
    'a status that is a float' => [renderResult(['status' => 200.5]), 'status'],
    'a status that is a bool' => [renderResult(['status' => true]), 'status'],
    'no head' => [array_diff_key(renderResult(), ['head' => 0]), 'head'],
    'a body that is null' => [renderResult(['body' => null]), 'body'],
    'headers that are a list' => [renderResult(['headers' => ['a']]), 'headers'],
    'a header that is a number' => [renderResult(['headers' => ['x-n' => 1]]), 'headers'],
    'no state' => [array_diff_key(renderResult(), ['state' => 0]), 'state'],
    'a state with no url' => [renderResult(['state' => ['props' => (object) []]]), 'state'],
    'a state with props that are a list' => [renderResult(['state' => ['url' => '/', 'props' => [1]]]), 'state'],
]);

it('makes Unavailable and RenderError kinds of VeneerException', function () {
    expect(is_subclass_of(Unavailable::class, VeneerException::class))->toBeTrue()
        ->and(is_subclass_of(RenderError::class, VeneerException::class))->toBeTrue()
        ->and(is_subclass_of(VeneerException::class, RuntimeException::class))->toBeTrue();
});

it('accepts a sidecar URL with a path and a slash at the end', function () {
    sidecar(['/veneer/render' => Http::response(renderResult())]);

    (new Client(TestCase::SIDECAR.'/veneer/', 0.5))->render('/');

    expect(lastRequest()->url())->toBe('http://sidecar.test:4300/veneer/render');
});

it('refuses a sidecar URL that is not http or https', function (string $url) {
    expect(fn () => new Client($url))->toThrow(InvalidArgumentException::class, 'the sidecar URL must be an http or https URL');
})->with(['unix:///tmp/veneer.sock', 'sidecar.test:4300', '', 'http://']);

it('takes the URL and the timeout of the config', function () {
    config(['veneer.sidecar_url' => 'http://127.0.0.1:4999/', 'veneer.timeout' => 3]);

    $client = app(Veneer::class)->client();

    expect($client->sidecarUrl)->toBe('http://127.0.0.1:4999')->and($client->timeout)->toBe(3.0);
});

it('is healthy when GET /health answers 200', function () {
    sidecar(['/health' => Http::response('ok')]);

    expect($this->client->healthy())->toBeTrue()
        ->and(lastRequest()->method())->toBe('GET')
        ->and(lastRequest()->url())->toBe('http://sidecar.test:4300/health');
});

it('is not healthy on 500 or when the connection fails', function (mixed $answer) {
    sidecar(['/health' => $answer]);

    expect($this->client->healthy())->toBeFalse();
})->with([
    '500' => [fn () => Http::response('no', 500)],
    'a failed connection' => [fn () => failedConnection()],
]);

it('posts the island request as JSON', function () {
    sidecar(['/island' => Http::response(['status' => 200, 'html' => ISLAND_HTML])]);

    $this->client->island('PostCard', ['post' => ['title' => 'Post 1']], ['accept-language' => 'fr']);

    $request = lastRequest();
    expect($request->method())->toBe('POST')
        ->and($request->url())->toBe('http://sidecar.test:4300/island')
        ->and($request->header('Content-Type'))->toBe(['application/json'])
        ->and($request->body())->toBe('{"name":"PostCard","props":{"post":{"title":"Post 1"}},"headers":{"accept-language":"fr"}}');
});

it('sends empty island props and headers as objects', function () {
    sidecar(['/island' => Http::response(['status' => 200, 'html' => ISLAND_HTML])]);

    $this->client->island('PostCard');

    expect(lastRequest()->body())->toBe('{"name":"PostCard","props":{},"headers":{}}');
});

it('returns the island markup of the sidecar', function () {
    sidecar(['/island' => Http::response(['status' => 200, 'html' => ISLAND_HTML])]);

    expect($this->client->island('PostCard', ['post' => ['title' => 'Post 1']]))->toBe(ISLAND_HTML);
});

it('raises a render error for an island on 400 and for an unknown island', function (int $status, string $message) {
    sidecar(['/island' => Http::response(['error' => $message], $status)]);

    expect(fn () => $this->client->island('Nope'))
        ->toThrow(fn (RenderError $error) => expect($error->getMessage())->toBe($message)->and($error->status)->toBe($status));
})->with([[400, 'props must be an object'], [404, 'no island Nope']]);

it('raises unavailable for an island on 500, on 503 with no JSON and on a failed connection', function (mixed $answer, string $message) {
    sidecar(['/island' => $answer]);

    expect(fn () => $this->client->island('PostCard'))->toThrow(Unavailable::class, $message);
})->with([
    '500' => [fn () => Http::response(['error' => 'the render failed'], 500), 'the sidecar answered 500: the render failed'],
    '503' => [fn () => Http::response('busy', 503, ['Content-Type' => 'text/plain']), 'the sidecar answered 503'],
    'a failed connection' => [fn () => failedConnection(), 'the sidecar at http://sidecar.test:4300 is not available'],
    'a body that is not JSON' => [fn () => Http::response('<div></div>'), 'the sidecar sent a body that is not JSON'],
]);

it('raises unavailable when the island answer does not keep the contract', function (mixed $answer, string $field) {
    sidecar(['/island' => Http::response(json_encode($answer))]);

    expect(fn () => $this->client->island('PostCard'))
        ->toThrow(Unavailable::class, "the sidecar sent an island that does not keep the contract: {$field}");
})->with([
    'no html' => [['status' => 200], 'html'],
    'html that is a number' => [['status' => 200, 'html' => 1], 'html'],
    'no status' => [['html' => ISLAND_HTML], 'status'],
    'a status that is a string' => [['status' => '200', 'html' => ISLAND_HTML], 'status'],
    'a status that is not 200' => [['status' => 201, 'html' => ISLAND_HTML], 'status'],
    'a list' => [[ISLAND_HTML], 'result'],
]);

it('refuses a bad island name or props that are not an object, and sends no request', function (mixed $name, mixed $props) {
    sidecar([]);

    expect(fn () => $this->client->island($name, $props))->toThrow(InvalidArgumentException::class);
    Http::assertNothingSent();
})->with([
    'a name with a space' => ['Post Card', []],
    'props that are a list' => ['PostCard', [1, 2]],
]);

const CLIENT_TOKEN = 'laravel-test-token-0123456789abcdef0123';
const NO_TOKEN = 'the sidecar answered 401: the client has no token. Give the client the token of the sidecar.';
const BAD_TOKEN = 'the sidecar answered 401: the token of the client is incorrect. Give the client the token of the sidecar.';

it('sends the token in the Authorization header of each request', function () {
    sidecar([
        '/render' => Http::response(renderResult()),
        '/island' => Http::response(['status' => 200, 'html' => ISLAND_HTML]),
        '/health' => Http::response('ok'),
    ]);
    $client = new Client(TestCase::SIDECAR, 0.5, CLIENT_TOKEN);

    $client->render('/');
    $client->island('PostCard');
    $client->healthy();

    expect(Http::recorded()->map(fn (array $pair) => [$pair[0]->url(), $pair[0]->header('Authorization')])->all())->toBe([
        ['http://sidecar.test:4300/render', ['Bearer '.CLIENT_TOKEN]],
        ['http://sidecar.test:4300/island', ['Bearer '.CLIENT_TOKEN]],
        ['http://sidecar.test:4300/health', ['Bearer '.CLIENT_TOKEN]],
    ]);
});

it('sends no Authorization header with no token or an empty token', function (?string $token) {
    sidecar(['/render' => Http::response(renderResult())]);

    (new Client(TestCase::SIDECAR, 0.5, $token))->render('/');

    expect(lastRequest()->hasHeader('Authorization'))->toBeFalse();
})->with(['no token' => [null], 'an empty token' => ['']]);

it('takes the token of the config', function () {
    config(['veneer.token' => CLIENT_TOKEN]);
    sidecar(['/render' => Http::response(renderResult())]);

    app(Veneer::class)->client()->render('/');

    expect(lastRequest()->header('Authorization'))->toBe(['Bearer '.CLIENT_TOKEN]);
});

it('raises a render error that tells that the client has no token on 401', function () {
    sidecar(['/render' => Http::response(['error' => 'unauthorized'], 401), '/island' => Http::response(['error' => 'unauthorized'], 401)]);

    foreach ([fn () => $this->client->render('/'), fn () => $this->client->island('PostCard')] as $call) {
        expect($call)->toThrow(fn (RenderError $error) => expect($error->getMessage())->toBe(NO_TOKEN)->and($error->status)->toBe(401));
    }
});

it('raises a render error that tells that the token is incorrect on 401, with no token in it', function () {
    sidecar(['/render' => Http::response(['error' => 'unauthorized'], 401), '/island' => Http::response(['error' => 'unauthorized'], 401)]);
    $client = new Client(TestCase::SIDECAR, 0.5, CLIENT_TOKEN);

    foreach ([fn () => $client->render('/'), fn () => $client->island('PostCard')] as $call) {
        expect($call)->toThrow(fn (RenderError $error) => expect($error->getMessage())->toBe(BAD_TOKEN)
            ->and($error->status)->toBe(401)
            ->and((string) $error)->not->toContain(CLIENT_TOKEN));
    }
});

it('does not put the token in the message of an error when the connection fails', function () {
    sidecar(['/render' => failedConnection()]);
    $client = new Client(TestCase::SIDECAR, 0.5, CLIENT_TOKEN);

    expect(fn () => $client->render('/'))
        ->toThrow(fn (Unavailable $error) => expect((string) $error)->not->toContain(CLIENT_TOKEN));
});

it('refuses a token with a character that is not visible ASCII, and does not show it', function (string $token) {
    // With the arguments in the trace, as in php.ini-development.
    $ignoreArgs = ini_set('zend.exception_ignore_args', '0');
    try {
        expect(fn () => new Client(TestCase::SIDECAR, 2, $token))->toThrow(function (InvalidArgumentException $error) {
            $frame = $error->getTrace()[0];
            expect($error->getMessage())->toBe('the token must be a string of visible ASCII characters, with no space')
                ->and($frame['class'].'::'.$frame['function'])->toBe(Client::class.'::__construct')
                ->and($frame['args'][2])->toBeInstanceOf(SensitiveParameterValue::class);
        });
    } finally {
        ini_set('zend.exception_ignore_args', (string) $ignoreArgs);
    }
})->with(['a space' => [CLIENT_TOKEN.' x'], 'a line break' => [CLIENT_TOKEN."\n"], 'a character that is not ASCII' => [CLIENT_TOKEN.'é']]);

it('does not show the token in print_r or var_dump', function () {
    $client = new Client(TestCase::SIDECAR, 0.5, CLIENT_TOKEN);
    ob_start();
    var_dump($client);
    $dump = (string) ob_get_clean();

    expect(print_r($client, true))->not->toContain(CLIENT_TOKEN)->toContain('sidecar.test')
        ->and($dump)->not->toContain(CLIENT_TOKEN)->toContain('sidecar.test');
});

