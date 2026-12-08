<?php

declare(strict_types=1);

// The end-to-end tests: the client, the page render and the islands with the real render sidecar
// of @veneer-ts/ssr and the blog app of its tests (packages/ssr/tests/fixtures/blog-app.mjs).
//
// They need Node 24 on the PATH (or VENEER_NODE) and the built packages (pnpm build in the root
// of the monorepo). The default run does not select them. Run them with: composer e2e

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\View\ViewException;
use Veneer\Laravel\Client;
use Veneer\Laravel\Facades\Veneer;
use Veneer\Laravel\Functions\Form;
use Veneer\Laravel\Markup;
use Veneer\Laravel\RenderError;
use Veneer\Laravel\Tests\Support\NodeSidecar;

const E2E_PROPS = ['post' => ['title' => 'From Laravel', 'tags' => ['a', 'b']]];
const E2E_BODY = '<main><article><h1>From Laravel</h1><ul class="tags"><li>a</li><li>b</li></ul></article></main>';
/** The server HTML of the PostCard island of the blog app for E2E_PROPS. */
const E2E_CARD = '<article class="post-card"><h2>From Laravel</h2><ul class="tags"><li>a</li><li>b</li></ul></article>';
/** The markup of the PostCard island for E2E_PROPS. */
const E2E_ISLAND = '<div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>'
    .'{"post":{"title":"From Laravel","tags":["a","b"]}}</script><div data-veneer-root>'.E2E_CARD.'</div></div>';

beforeEach(function () {
    $this->url = NodeSidecar::instance()->url;
    config(['veneer.sidecar_url' => $this->url, 'veneer.timeout' => 10]);
    $this->client = new Client($this->url, 10);
});

it('finds the sidecar healthy', function () {
    expect($this->client->healthy())->toBeTrue();
});

it('renders a post with the props of Laravel', function () {
    $result = $this->client->render('/posts/3', ['accept-language' => 'en'], E2E_PROPS);

    expect($result->status)->toBe(200)
        ->and($result->body)->toBe(E2E_BODY)
        ->and($result->headers)->toBe([])
        ->and(json_encode($result->state))->toBe(json_encode(['url' => '/posts/3', 'props' => E2E_PROPS]));
});

it('sends the CSRF field and the form state, and the sidecar accepts them', function () {
    $form = Form::readCookie(sharedFixture('form-calls.json')->pageCookie[0]->cookie, false);

    $result = $this->client->render('/posts/3', [], E2E_PROPS, ['field' => '_token', 'token' => 'k9+/Zx=='], $form);

    expect($result->status)->toBe(200)
        ->and($result->body)->toBe(E2E_BODY);
});

it('gives 404 for a URL that no route of the app has', function () {
    $result = $this->client->render('/nothing/here');

    expect($result->status)->toBe(404)
        ->and($result->body)->toBe('');
});

it('raises a render error 400 for a URL of a different host', function () {
    expect(fn () => $this->client->render('//evil.example/posts/1'))
        ->toThrow(function (RenderError $error) {
            expect($error->status)->toBe(400)
                ->and($error->getMessage())->toBe('url must be a path on this site, for example "/posts/1"');
        });
});

it('renders the PostCard island', function () {
    expect($this->client->island('PostCard', E2E_PROPS, ['accept-language' => 'en']))->toBe(E2E_ISLAND);
});

it('gives the bytes of Markup::island() for the island', function () {
    expect($this->client->island('PostCard', E2E_PROPS))
        ->toBe(Markup::island('PostCard', E2E_PROPS, E2E_CARD)->toHtml());
});

it('raises a render error 404 for an unknown island', function () {
    expect(fn () => $this->client->island('Nope'))
        ->toThrow(function (RenderError $error) {
            expect($error->status)->toBe(404)
                ->and($error->getMessage())->toBe('no island Nope');
        });
});

it('renders the island in a Blade view', function () {
    $this->get('/islands/show')
        ->assertOk()
        ->assertContent('<main>'.E2E_ISLAND."</main>\n");
});

it('renders the island with the facade', function () {
    expect(Veneer::island('PostCard', E2E_PROPS)->toHtml())->toBe(E2E_ISLAND);
});

it('raises the render error of an unknown island from a Blade view', function () {
    $this->withoutExceptionHandling();

    expect(fn () => $this->get('/islands/unknown'))
        ->toThrow(function (ViewException $error) {
            expect($error->getPrevious())->toBeInstanceOf(RenderError::class)
                ->and($error->getPrevious()->getMessage())->toBe('no island Nope');
        });
});

it('renders the page of a route with the bytes of pageHtml()', function () {
    $response = $this->get('/posts/3', ['Accept-Language' => 'en']);

    $state = Markup::stateScript(['url' => '/posts/3', 'props' => E2E_PROPS])->toHtml();
    $response->assertOk()->assertSee('<body>'.E2E_BODY.$state.'</body>', false);
    expect($response->getContent())
        ->toBe(Veneer::pageHtml($this->client->render('/posts/3', ['accept-language' => 'en'], E2E_PROPS)));
});

it('gives the status 404 of the app with the page', function () {
    $response = Veneer::render(Request::create('/nothing/here'));

    expect($response->getStatusCode())->toBe(404)
        ->and($response->getContent())->toBe(Veneer::pageHtml([
            'head' => '',
            'body' => '',
            'state' => ['url' => '/nothing/here', 'props' => []],
        ]));
});

it('gives the page for the browser when the render of the app fails (500)', function () {
    Log::spy();

    $response = Veneer::render(Request::create('/broken'), E2E_PROPS);

    expect($response->getStatusCode())->toBe(200)
        ->and($response->getContent())->toBe(Veneer::fallbackPageHtml(['url' => '/broken', 'props' => E2E_PROPS]));
    Log::shouldHaveReceived('warning')->once()
        ->withArgs(fn (string $message) => str_starts_with($message, 'veneer: the sidecar is not available (the sidecar answered 500'));
});

it('renders with the token of the config through a sidecar that needs it', function () {
    $url = NodeSidecar::withToken()->url;
    config(['veneer.sidecar_url' => $url, 'veneer.token' => NodeSidecar::TOKEN]);
    $client = new Client($url, 10, NodeSidecar::TOKEN);

    expect($client->render('/posts/3', [], E2E_PROPS)->body)->toBe(E2E_BODY)
        ->and($client->island('PostCard', E2E_PROPS))->toBe(E2E_ISLAND);
    $this->get('/islands/show')->assertOk()->assertContent('<main>'.E2E_ISLAND."</main>\n");
    expect($this->get('/posts/3')->assertOk()->getContent())->toContain('<body>'.E2E_BODY);
});

it('raises a render error 401 with no token or a bad token', function (?string $token, string $cause) {
    $url = NodeSidecar::withToken()->url;
    $client = new Client($url, 10, $token);
    $message = "the sidecar answered 401: {$cause}. Give the client the token of the sidecar.";

    foreach ([fn () => $client->render('/posts/3', [], E2E_PROPS), fn () => $client->island('PostCard', E2E_PROPS)] as $call) {
        expect($call)->toThrow(fn (RenderError $error) => expect($error->status)->toBe(401)->and($error->getMessage())->toBe($message));
    }
    config(['veneer.sidecar_url' => $url, 'veneer.token' => $token]);
    expect(fn () => $this->withoutExceptionHandling()->get('/posts/3'))->toThrow(RenderError::class, $message);
})->with([
    'no token' => [null, 'the client has no token'],
    'a bad token' => ['a-wrong-laravel-token-0123456789abcdef', 'the token of the client is incorrect'],
]);

