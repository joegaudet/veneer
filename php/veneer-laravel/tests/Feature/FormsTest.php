<?php

declare(strict_types=1);

// The form post of a server form against the shared cases of @veneer-ts/ssr
// (packages/ssr/tests/fixtures/form-calls.json): each case of the hosts "all" and "csrf" goes
// through the real stack of Laravel (the "web" group, EncryptCookies, the session and the CSRF
// check of Laravel). The CSRF field of Laravel is "_token" (ValidateCsrfToken reads it), so the
// test puts "_token" in the place of the field "authenticity_token" of the fixture.
//
// Symfony writes each Set-Cookie header again (attributes in lower case, an added "expires"), so
// the test compares the cookie of a case as a Symfony Cookie: the name, the value bytes, the path,
// Max-Age, SameSite, HttpOnly and Secure.

use Illuminate\Foundation\Http\Middleware\ValidateCsrfToken;
use Illuminate\Foundation\Http\Middleware\VerifyCsrfToken;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\TestResponse;
use Symfony\Component\HttpFoundation\Cookie;
use Veneer\Laravel\Functions\Form;
use Veneer\Laravel\Tests\TestCase;

beforeEach(function () {
    $this->app->bind(ValidateCsrfToken::class, CsrfCheckInTests::class);
    $this->app->bind(VerifyCsrfToken::class, CsrfCheckInTests::class);
});

/** The cases of form-calls.json for a host that checks the CSRF token. */
function csrfFormCases(): array
{
    $cases = [];
    foreach (sharedFixture('form-calls.json')->cases as $case) {
        if ($case->hosts !== 'origin') {
            $cases[$case->name] = [$case->request, $case->response];
        }
    }

    return $cases;
}

/** The request of a case with the CSRF field of Laravel in the body. */
function laravelFormRequest(object $request): object
{
    $field = sharedFixture('form-calls.json')->csrfField;
    $request = clone $request;
    $request->body = str_replace(
        ['{csrfField}', "{$field}=", '{csrf}'],
        ['_token='.rawurlencode(CSRF_TOKEN).'&', '_token=', rawurlencode(CSRF_TOKEN)],
        $request->body,
    );

    return $request;
}

/** The form cookie of an answer (veneer-form or __Host-veneer-form), or null. */
function formCookieOf(TestResponse $answer): ?Cookie
{
    foreach ($answer->headers->getCookies() as $cookie) {
        if (in_array($cookie->getName(), [Form::COOKIE, Form::SECURE_COOKIE], true)) {
            return $cookie;
        }
    }

    return null;
}

/** Expects that the cookie has the name, the value and the attributes of the Set-Cookie text. */
function expectSameCookie(?Cookie $cookie, string $setCookie): void
{
    $expected = Cookie::fromString($setCookie);
    expect($cookie)->not->toBeNull()
        ->and([$cookie->getName(), $cookie->getValue(), $cookie->getPath(), $cookie->getMaxAge(), $cookie->getSameSite(), $cookie->isHttpOnly(), $cookie->isSecure(), $cookie->getDomain()])
        ->toBe([$expected->getName(), $expected->getValue(), $expected->getPath(), $expected->getMaxAge(), $expected->getSameSite(), $expected->isHttpOnly(), $expected->isSecure(), $expected->getDomain()]);
}

it('answers each shared form case of a csrf host', function (object $request, object $response) {
    $answer = sendCase(laravelFormRequest($request));

    expect($answer->getStatusCode())->toBe($response->status)
        ->and($answer->getContent())->toBe($response->body)
        // Symfony adds "private" to a Cache-Control with no public or private directive.
        ->and($answer->headers->get('Cache-Control'))->toBe('no-store, private');
    $headers = (array) $response->headers;
    if (isset($headers['content-type'])) {
        expect($answer->headers->get('Content-Type'))->toBe($headers['content-type']);
    }
    if (isset($headers['location'])) {
        expect($answer->headers->get('Location'))->toBe($headers['location']);
    }
    if (isset($headers['set-cookie'])) {
        expectSameCookie(formCookieOf($answer), $headers['set-cookie']);
    } else {
        expect(formCookieOf($answer))->toBeNull();
    }
})->with(fn () => csrfFormCases());

it('does not encrypt the veneer-form cookie', function () {
    $case = collect(sharedFixture('form-calls.json')->cases)->firstWhere('name', 'an exception, with no Veneer-Function: 303 with the cookie of the kind failed');

    $value = formCookieOf(sendCase(laravelFormRequest($case->request)))->getValue();

    expect(Form::readCookie(Form::COOKIE.'='.$value, false)?->name)->toBe('fail');
});

it('does not encrypt the __Host-veneer-form cookie on HTTPS', function () {
    $case = collect(sharedFixture('form-calls.json')->cases)->firstWhere('name', 'an exception, with no Veneer-Function: 303 with the cookie of the kind failed');
    $request = laravelFormRequest($case->request);
    $request->secure = true;
    $request->headers = (object) [...(array) $request->headers, 'origin' => 'https://app.test'];

    $cookie = formCookieOf(sendCase($request));

    expect($cookie->getName())->toBe(Form::SECURE_COOKIE)
        ->and(Form::readCookie(Form::SECURE_COOKIE.'='.$cookie->getValue(), true)?->name)->toBe('fail');
});

it('keeps a field name that starts with a NUL byte in the cookie, as an unknown key', function () {
    $request = (object) [
        'method' => 'POST',
        'path' => '/_veneer/fn/create-comment',
        'headers' => (object) ['host' => 'app.test', 'origin' => 'http://app.test', 'content-type' => Form::CONTENT_TYPE],
        'body' => '{csrfField}_veneer_return=%2F&%00x=1&post-id=1&body=x',
    ];

    $answer = sendCase(laravelFormRequest($request));

    $json = '{"name":"create-comment","error":{"kind":"invalid","fields":{"\\u0000x":["is not allowed"]}},"values":{"\\u0000x":"1","post-id":"1","body":"x"}}';
    expect($answer->getStatusCode())->toBe(303);
    expectSameCookie(formCookieOf($answer), Form::COOKIE.'='.rtrim(strtr(base64_encode($json), '+/', '-_'), '=').'; Path=/; Max-Age=60; SameSite=Lax; HttpOnly');
});

it('reads the form state of each pageCookie case', function (string $cookie, ?object $form, bool $secure) {
    $state = Form::readCookie($cookie, $secure);

    expect($state === null ? null : Veneer\Laravel\Json::stringify($state))
        ->toBe($form === null ? null : Veneer\Laravel\Json::stringify($form));
})->with(function () {
    $cases = [];
    foreach (sharedFixture('form-calls.json')->pageCookie as $case) {
        $cases[$case->name] = [$case->cookie, $case->form, $case->secure ?? false];
    }

    return $cases;
});

it('sends the CSRF field and the form state to the sidecar, puts them in the state and deletes the cookie', function () {
    Http::fake([TestCase::SIDECAR.'/render' => Http::response(['status' => 200, 'headers' => (object) [], 'head' => '', 'body' => '', 'state' => ['url' => '/web/posts/1', 'props' => []]])]);
    $case = sharedFixture('form-calls.json')->pageCookie[0];

    $response = test()->withSession(['_token' => CSRF_TOKEN])->withHeader('Cookie', $case->cookie)->get('/web/posts/1');

    $sent = json_decode(Http::recorded()->last()[0]->body());
    $form = Veneer\Laravel\Json::stringify($case->form);
    expect(Veneer\Laravel\Json::stringify($sent->csrf))->toBe('{"field":"_token","token":"'.CSRF_TOKEN.'"}')
        ->and(Veneer\Laravel\Json::stringify($sent->form))->toBe($form)
        ->and($response->getContent())->toContain(
            '{"url":"/web/posts/1","props":{},"csrf":"'.CSRF_TOKEN.'","csrfField":"_token","form":'.Veneer\Laravel\Markup::scriptJson($case->form).'}',
        );
    expectSameCookie(formCookieOf($response), sharedFixture('form-calls.json')->deleteCookie);
});

it('deletes a veneer-form cookie with a bad value, and sends no form state', function () {
    Http::fake([TestCase::SIDECAR.'/render' => Http::response(['status' => 200, 'headers' => (object) [], 'head' => '', 'body' => '', 'state' => ['url' => '/posts/1', 'props' => []]])]);

    $response = test()->withHeader('Cookie', 'veneer-form=bm90IGpzb24')->get('/posts/1');

    expect(json_decode(Http::recorded()->last()[0]->body()))->not->toHaveProperty('form')
        ->and(json_decode(Http::recorded()->last()[0]->body()))->not->toHaveProperty('csrf');
    expectSameCookie(formCookieOf($response), sharedFixture('form-calls.json')->deleteCookie);
});

it('does not delete a cookie that the request does not have', function () {
    Http::fake([TestCase::SIDECAR.'/render' => Http::response(['status' => 200, 'headers' => (object) [], 'head' => '', 'body' => '', 'state' => ['url' => '/posts/1', 'props' => []]])]);

    expect(formCookieOf(test()->get('/posts/1')))->toBeNull();
});

it('reads and deletes the __Host-veneer-form cookie on HTTPS', function () {
    Http::fake([TestCase::SIDECAR.'/render' => Http::response(['status' => 200, 'headers' => (object) [], 'head' => '', 'body' => '', 'state' => ['url' => '/posts/1', 'props' => []]])]);
    $case = collect(sharedFixture('form-calls.json')->pageCookie)->firstWhere('name', 'on HTTPS, the __Host-veneer-form cookie, after a plain veneer-form cookie');

    $response = test()->withHeader('Cookie', $case->cookie)->get('https://app.test/posts/1');

    expect(Veneer\Laravel\Json::stringify(json_decode(Http::recorded()->last()[0]->body())->form))->toBe(Veneer\Laravel\Json::stringify($case->form));
    expectSameCookie(formCookieOf($response), sharedFixture('form-calls.json')->deleteCookieSecure);
});

it('does not read or delete a plain veneer-form cookie on HTTPS', function () {
    Http::fake([TestCase::SIDECAR.'/render' => Http::response(['status' => 200, 'headers' => (object) [], 'head' => '', 'body' => '', 'state' => ['url' => '/posts/1', 'props' => []]])]);

    $response = test()->withHeader('Cookie', sharedFixture('form-calls.json')->pageCookie[0]->cookie)->get('https://app.test/posts/1');

    expect(json_decode(Http::recorded()->last()[0]->body()))->not->toHaveProperty('form')
        ->and(formCookieOf($response))->toBeNull();
});
