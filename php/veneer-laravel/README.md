# joegaudet/veneer-laravel

The Laravel adapter of [Veneer](https://ember-workbench.dev/veneer/). A Laravel route loads the data
for a page and sends it to the Veneer render sidecar as props. The sidecar renders the Ember app
in Node. The package writes the HTML and the state of the page into a Blade view. The Ember app
in the browser reads the props from the page, so it does not fetch the data again.

> Veneer is not released. Do not use this package in production yet.

The package does the same things as the Rails gem (`ruby/veneer-rails`) and the Django package
(`python/veneer-django`). The state script, the markup of an island and the HTML document of a
page have the same bytes as the functions of `@veneer-ts/ssr` in Node.

## How it works

1. A browser requests a page from Laravel, for example `/posts/1`.
2. The route loads the data and calls `Veneer::render($request, [...])`.
3. The package sends a render request to the sidecar: `POST /render` with
   `{ "url": "/posts/1", "headers": { ... }, "props": { ... } }`.
4. The sidecar renders the Ember app for the URL and sends the result: the status, the HTML for
   the `<head>` and the `<body>`, the headers and the state.
5. The package renders the view `veneer::page` with the HTML and a state script,
   `<script type="application/json" id="veneer-state">`. The script has the same bytes as
   `stateScript()` of `@veneer-ts/ssr`.

The render contract is in `packages/ssr/src/contract.ts` of the monorepo.

## Install

The package is not on Packagist. Add it from a clone of the monorepo with a path repository in
the `composer.json` of your app:

```json
{
  "repositories": [{ "type": "path", "url": "../veneer/php/veneer-laravel" }]
}
```

Then run:

```bash
composer require "joegaudet/veneer-laravel:@dev"
```

The package needs PHP 8.2 or later and Laravel 11 or 12. Laravel finds the service provider
`Veneer\Laravel\VeneerServiceProvider` and the facade `Veneer` itself (package discovery).

Start the render sidecar next to the Laravel server. It is the `veneer-sidecar` command of
`@veneer-ts/ssr`:

```bash
npx veneer-sidecar dist/ssr/ssr.js --port 4300 --host 127.0.0.1
```

To give the sidecar a token, see [The token](#the-token).

## Configure

The config works with no change. To change it, publish the file `config/veneer.php`:

```bash
php artisan vendor:publish --tag=veneer-config
```

| Key               | Default                                        | Description                                                                                                                |
| ----------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `sidecar_url`     | `env('VENEER_URL')` or `http://127.0.0.1:4300` | The URL of the render sidecar.                                                                                             |
| `token`           | `env('VENEER_TOKEN')` or `null`                | The token of the sidecar. See [The token](#the-token). `null` or `''` gives no token.                                      |
| `timeout`         | `2`                                            | The time limit in seconds to connect to the sidecar, and for all of one request.                                           |
| `forward_headers` | `['accept-language']`                          | The request headers that go to the sidecar. The package writes each name in lower case. No other header goes.              |
| `fallback`        | `true`                                         | When the sidecar is not available, render the page for the browser only. When `false`, throw `Veneer\Laravel\Unavailable`. |
| `view`            | `'veneer::page'`                               | The view of `Veneer::render()`. `'veneer::page'` is the view of the package.                                               |
| `assets`          | no tags                                        | The tags of the Ember app: `styles` and `scripts` (lists of URLs), `head` and `body` (HTML). See [The page](#the-page).    |
| `lang`            | `null`                                         | The `lang` attribute of `<html>`, for example `'en'`. With `null`, `<html>` has no `lang`.                                 |
| `root_id`         | `null`                                         | The id of a `<div>` around the HTML of the app. With `null`, the `<body>` is the root element of the app, as in Rails.     |

## The route

Without Veneer, the route renders a Blade view, or the page of a client-only Ember app:

```php
Route::get('/posts/{post}', function (Post $post) {
    return view('posts.show', ['post' => $post]);
});
```

With Veneer, the route sends the data to the Ember app as props:

```php
use Illuminate\Http\Request;
use Veneer\Laravel\Facades\Veneer;

Route::get('/posts/{post}', function (Request $request, Post $post) {
    return Veneer::render($request, ['post' => new PostResource($post)]);
});
```

The response macro `veneer()` does the same with the current request:

```php
return response()->veneer(['post' => new PostResource($post)]);
```

`Veneer::render($request, $props = [], $status = null, $view = null, $data = [])`:

- `props`: the data of the page. It must be a JSON object: an array with string keys, a
  `stdClass` object, a model, an API resource, or a different `Arrayable` or
  `JsonSerializable` object. An empty array is `{}`. A list, for example `[1, 2]`, is not an
  object: the package throws `InvalidArgumentException` and sends no request.
- `status`: the HTTP status of the response. Without it, the status of the sidecar applies. For
  example, the sidecar sends 404 when no route of the Ember app matches the URL.
- `view`: the view of the page. The default is the config `veneer.view`.
- `data`: more data for the view.

The sidecar gets the path and the query of the request as the URL, the request headers of
`forward_headers`, and the props. The package adds the headers of the result to the response.
When the URL of the request is not a path on this site, `render()` throws
`NotFoundHttpException` and sends no request.

When the Ember app redirects, the sidecar sends a 3xx status and a `location` header. The
package then sends a redirect to that location. The location must be a path on this site: for a
different location, for example `//evil.example/`, the package throws
`Veneer\Laravel\UnsafeRedirect`.

The package writes the props as `JSON.stringify()` of JavaScript writes them. For example, the
float `1.0` is `1`, and the key `"2"` comes before the key `"a"`. Thus the state of the page has
the same bytes as the state from Node.

The Ember app reads the props with the `veneer` service of `@veneer-ts/ember`:

```ts
export default class PostRoute extends Route {
  @service declare veneer: VeneerService
  model({ id }: { id: string }) {
    return this.veneer.take<Post>('post') ?? this.store.findRecord('post', id)
  }
}
```

## The page

The view of the package is `veneer::page`. It writes the head HTML of the sidecar in the
`<head>`. It writes the body HTML and the state script in the `<body>`. Without `root_id`, the
sidecar renders the app into the `<body>`, so the `<body>` is the root element of the app.

The view does not know the script and style tags of your Ember app. Give them in the config
`assets`:

```php
'assets' => [
    'styles' => ['/build/app.css'],
    'scripts' => ['/build/app.js'],
    'head' => '',
    'body' => '',
],
'lang' => 'en',
```

With this config, the page of `/posts/1` is:

```text
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Hello</title>
    <link rel="stylesheet" href="/build/app.css">
    <script type="module" src="/build/app.js"></script>
  </head>
  <body><main>...</main><script type="application/json" id="veneer-state">{"url":"/posts/1","props":{"post":{"title":"Hello"}}}</script></body>
</html>
```

The view writes the same bytes as `pageHtml()` of `@veneer-ts/ssr`, with the same options.
`Veneer::pageHtml($page)` gives this document with the options of the config, and
`Veneer::fallbackPageHtml($state)` gives the page for the browser only. For other options, call
`Veneer\Laravel\Markup::pageHtml($page, $assets, $lang, $rootId)`. The Rails gem
(`Veneer.page_html`) and Node give the same bytes for the same page.

For Vite, publish the view and write `@vite(...)` in its `<head>`:

```bash
php artisan vendor:publish --tag=veneer-views
```

Laravel then uses `resources/views/vendor/veneer/page.blade.php` of your app. To use a
different view, set the config `view`, or give `view:` to `Veneer::render()`. The view gets these
variables:

- `$veneerHead`: the HTML for the `<head>`: the title and the meta tags of the page.
- `$veneerBody`: the HTML of the app. It is empty in the page for the browser (the fallback).
- `$veneerState`: the state script. Put it after `$veneerBody`.
- `$veneerAssets`, `$veneerLang` and `$veneerRootId`: the config `assets`, `lang` and `root_id`.

`$veneerHead`, `$veneerBody` and `$veneerState` are `HtmlString` objects, so `{{ }}` writes them
with no escapes. These names replace the same names in `data`.

## The fallback

When the sidecar is not available, `Veneer::render()` renders the page for the browser. The view
gets an empty body and the state script with the props. The Ember app then renders the page in
the browser from the props. The status is 200, or the `status` of `Veneer::render()`. The
package writes a warning to the Laravel log.

The sidecar is not available when:

- the connection fails, for example because the sidecar does not run,
- the time limit (`timeout`) goes by,
- the sidecar sends a 5xx status,
- the answer does not keep the render contract, for example when it is not JSON.

When the sidecar refuses the request (a 4xx status), `Veneer::render()` throws
`Veneer\Laravel\RenderError` with the message of the sidecar. A fallback does not help in this
case: the request does not keep the contract. Fix the code of the host. A 401 also throws
`Veneer\Laravel\RenderError`: the message tells that the client has no token, or that its token
is incorrect. Fix the `token` key of the config.

To turn off the fallback, set `'fallback' => false`. `Veneer::render()` then throws
`Veneer\Laravel\Unavailable`.

## Islands

An island is one Ember component in a page that Laravel renders. The sidecar renders the
component on the server, and the Ember app boots the component in the browser. An island does
not use the Ember router. Thus a page can have Blade views and one or more islands.

The module of the sidecar must export `renderIsland` next to `render`.
`createIslandRenderer({ islands: { PostCard } })` of `@veneer-ts/ssr/ember` makes it.

Write an island in a Blade view with the directive `@veneerIsland(name, props)`:

```blade
<h1>{{ $post->title }}</h1>
@veneerIsland('PostCard', ['post' => new PostResource($post)])
```

In PHP, `Veneer::island($name, $props = [], $request = null)` gives the same markup as an
`HtmlString`.

- `name`: the name of the island in `renderIsland`, for example `'PostCard'`. The name must
  match `/^[A-Za-z][A-Za-z0-9_.-]*$/`. For a different name, the package throws
  `InvalidArgumentException` and sends no request.
- `props`: the args of the component. They are a JSON object, as the props of a page.
- `request`: the request of the forwarded headers. The default is the current request.

The sidecar gets the request headers of `forward_headers`, the name and the props:
`POST /island` with `{ "name": "PostCard", "props": { ... }, "headers": { ... } }`.

The directive writes this markup on one line. It has the props and the server HTML of the
component:

```text
<div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>{"post":{"title":"Hello"}}</script><div data-veneer-root><article>...</article></div></div>
```

The props script has the same escapes as the state script. In the browser,
`bootIslands({ islands: { PostCard }, owner })` of `@veneer-ts/ember` finds each island, reads
its props and renders the component into the `data-veneer-root` element. The component replaces
the server HTML.

`Veneer\Laravel\Markup::island($name, $props, $body)` gives the markup with no sidecar. It has
the same bytes as `islandMarkup()` of `@veneer-ts/ssr`.

### The fallback of an island

When the sidecar is not available (for the causes in [The fallback](#the-fallback)), the
directive writes the markup with the props and an empty `data-veneer-root` element:

```text
<div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>{"post":{"title":"Hello"}}</script><div data-veneer-root></div></div>
```

The package writes a warning to the Laravel log. The Ember app then renders the island in the
browser from the props. The status of the page does not change.

When the sidecar refuses the request (a 4xx status), the directive throws
`Veneer\Laravel\RenderError`. For example, the sidecar sends 404 when `renderIsland` has no
island with the name. Laravel shows the error in a `ViewException`, and the `RenderError` is
its previous exception.

To turn off the fallback, set `'fallback' => false`. The directive then throws
`Veneer\Laravel\Unavailable`.

## Server functions

Declare each function in `routes/veneer.php` (the config `veneer.functions.routes`). The name
and the keys are in snake case in PHP, and in kebab case on the wire.

```php
use Illuminate\Http\Request;
use Veneer\Laravel\Facades\Veneer;

Veneer::function('create_comment', [
    'post_id' => 'required|integer|min:1',
    'body'    => 'required|string|min:1|max:2000',
], function (Request $request, array $args) {
    $comment = $request->user()->comments()->create($args);
    Veneer::refresh();
    return $comment->only('id', 'body');
})->returns([
    'id'   => 'required|integer',
    'body' => 'required|string',
]);
```

- The rules make the JSON Schema of the manifest. These rules convert: `required`, `nullable`,
  `string`, `integer`, `numeric`, `boolean`, `array`, `min`, `max` and `in`. A key with a dot is
  a key of an object (`author.user_id`), and `.*` is the items of a list (`tags.*`). Each key
  needs its own rules, also `author`. Each other rule throws an `InvalidArgumentException`.
- Veneer checks the args against that schema before the function runs. The validator of
  Laravel does not check them.
- The types are strict JSON types: `integer` refuses `"1"`, and `boolean` refuses `0` and `1`.
  `required` means only that the key is there. To refuse an empty string or an empty list, add
  `min:1`.
- `returns()` takes an array of rules for an object, or one rule (`'integer'`) for one value.
  With no `returns()`, the function returns `null`. A key that the result schema does not
  declare is not sent.
- `Veneer::refresh()` tells the client to get the props of the page again.

`VeneerServiceProvider` adds `POST /_veneer/fn/{name}` (the config `veneer.functions.prefix`) in
the `web` group, so the CSRF check of Laravel applies. The state script of each page with a
session carries the CSRF token, and the client sends it in the `X-CSRF-Token` header. A failed
CSRF check gets the 403 answer of the contract, not the 419 page. An `Origin` header, when the
call has one, must be the site or an origin of `veneer.functions.allowed_origins`.

An origin in `allowed_origins` can send a form post with no CORS preflight: a form body does
not need the `Veneer-Function` header. Add only the origins that you trust.

### Forms with no JavaScript

A `<ServerForm>` of the Ember app posts `application/x-www-form-urlencoded` to the same
endpoint. The CSRF field of Laravel is `_token`: `ValidateCsrfToken` reads it before the
controller. Each page render sends `csrf` (`{"field": "_token", "token": ...}`) to the sidecar,
so the server render writes the hidden field. The state script has `csrf` and `csrfField`.

- The adapter reads the raw body, not `$request->input()`. PHP changes a `.` in a field name to
  `_`, and keeps only the last of the repeated fields. `TrimStrings` changes the texts.
- A field name is a kebab key path (`author.name`). The args schema converts each text, then the
  schema check runs. The `_veneer_` fields and `_token` are not args.
- With `Veneer-Function: 1` (the JavaScript path), the answer is the JSON of the contract.
- With no JavaScript, the answer is a 303 to the `_veneer_return` field (a path on this site,
  else `/`). After a 422 or a 500, the answer also sets the form cookie with the error and the
  texts. On HTTP, the cookie is `veneer-form`. On HTTPS, it is `__Host-veneer-form` with
  `Secure`, so a subdomain cannot set it.
- The texts in the cookie do not include a password field: a field whose name, at its last
  dot-separated part, matches `(^|-)password(-|$)` (`password`, `current-password`,
  `user.password`). The args of the function keep these fields.
- `multipart/form-data` gets 415.
- The next page render, or props-only answer, reads the cookie of its scheme, puts it in the
  state as `form`, sends it to the sidecar, and deletes it. It ignores the cookie of the other
  scheme.

`VeneerServiceProvider` adds `veneer-form` and `__Host-veneer-form` to the cookies that
`EncryptCookies` does not encrypt, so the cookie has the bytes of the contract. Symfony writes
each `Set-Cookie` header in its own form, with the same name, value and attributes.

A form post from a page with `Referrer-Policy: no-referrer` sends `Origin: null`
(https://fetch.spec.whatwg.org/#serializing-a-request-origin). The adapter refuses it with 403.
Do not use `no-referrer` on a page with a server form. Use `strict-origin-when-cross-origin`
(the default of the browsers) or `same-origin`.

Write the manifest for the Ember app:

```sh
php artisan veneer:functions --out resources/js/server-functions.json
```

### JS functions in the sidecar

The render sidecar can also run server functions that are written in JS. Write their manifest
with the `veneer` CLI, and start the sidecar with the same module:

```sh
npx veneer manifest app/js-functions.ts --runtime js --out js-functions.json
npx veneer-sidecar dist/ssr/ssr.js --functions app/js-functions.ts --port 4300 --host 127.0.0.1
```

The sidecar runs functions only with a token (`--token-file <path>` or
`VENEER_SIDECAR_TOKEN`), because a function trusts the context that the host sends.

Then set the config `veneer.functions.js_manifest` to the path of that file, for example
`base_path('js-functions.json')`:

- Veneer reads the JS manifest when the app boots. A bad file, or a name that is in the JS
  manifest and in `routes/veneer.php`, stops the app with an `InvalidArgumentException`.
- `veneer:functions` writes one manifest with the PHP functions and the JS functions.
- A call of a JS function gets each check of a call of a PHP function: the CSRF token, the
  `Origin`, the name, the content type, the size, the body and the schema of the JS manifest
  (422). Then Veneer sends `POST /function` to the sidecar with the name, the checked args, the
  context and the token of the sidecar.
- The client gets the status and the body of the sidecar when they are an answer of the contract
  (200, 404, 422 or 500). Each other answer (for example 401, 503, a refused connection or the
  time limit) gives `500 {"ok":false,"error":{"kind":"failed"}}`, and one error line goes to the
  log. The log line does not contain the token.
- The config `veneer.functions.timeout` is the time limit of one call, in seconds. The default
  is 12: the time limit of the sidecar (10 seconds) and a margin. It is not the render timeout
  `veneer.timeout`.

The context is the data that the JS function gets from Laravel, for example the user. Give it
with a callback, in `routes/veneer.php` or in the `boot()` method of a service provider:

```php
use Illuminate\Http\Request;
use Veneer\Laravel\Facades\Veneer;

Veneer::functionContext(fn (Request $request) => [
    'user' => $request->user()?->only('id', 'name'),
]);
```

The callback must give a JSON object (an array with string keys, a `stdClass` or an `Arrayable`
object). With no callback, the context is `{}`. Another value, or an exception, gives 500
`failed` and a log line, and Veneer sends no request to the sidecar.

## The client

`Veneer::client()` gives a client with the config. You can also make one:

```php
use Veneer\Laravel\Client;
use Veneer\Laravel\Markup;

$client = new Client('http://127.0.0.1:4300', timeout: 2, token: env('VENEER_TOKEN'));
$result = $client->render('/posts/1', ['accept-language' => 'en'], ['post' => ['title' => 'Hello']]);
$result->status;       // 200
$result->head;         // '<title>Hello</title>'
$result->body;         // '<main>...</main>'
$result->isRedirect(); // false
Markup::stateScript($result->state); // HtmlString: '<script type="application/json" id="veneer-state">...</script>'
$client->island('PostCard', ['post' => ['title' => 'Hello']], ['accept-language' => 'en']);
// '<div data-veneer-island="PostCard">...</div>'
$client->healthy();    // true when GET /health answers 200
```

`render()` and `island()` throw `Veneer\Laravel\RenderError` for a 4xx status and
`Veneer\Laravel\Unavailable` for the other failures. Both are kinds of
`Veneer\Laravel\VeneerException`. Their `status` is the HTTP status of the sidecar, or `null`
when no answer came. `island()`
throws `InvalidArgumentException` for a bad name or for props that are not a JSON object, and
then sends no request. The client uses the HTTP client of Laravel (`Http`), so `Http::fake()`
works in the tests of your app. It does not use the HTTP proxy of the environment.

With a token, each request (also `healthy()`) has the header `Authorization: Bearer TOKEN`. A
token with a character that is not visible ASCII throws `InvalidArgumentException`, and the
message does not show it.

When the app has the OpenTelemetry API (the package `open-telemetry/api`), each POST of the
client has the W3C headers `traceparent` and `tracestate` of the active context. The sidecar then
makes its span a child of the span of the host. The package has no dependency on OpenTelemetry:
with no OpenTelemetry, or with no SDK, the client sends no trace header.

## The token

Give the same token to the sidecar and to Laravel. Use a token of 32 or more visible ASCII
characters, with no space, for example the output of `openssl rand -hex 32`.

- The sidecar reads the token from the file of `--token-file <path>`, or else from the env var
  `VENEER_SIDECAR_TOKEN`. There is no `--token` option: the process list shows each argument.

  ```bash
  npx veneer-sidecar dist/ssr/ssr.js --host 10.0.0.5 --token-file /run/secrets/veneer-token
  ```

- Laravel reads the env var `VENEER_TOKEN` (`'token' => env('VENEER_TOKEN')` in
  `config/veneer.php`). Put it in `.env`, not in the published config file:

  ```dotenv
  VENEER_TOKEN=0123...
  ```

With a token, the sidecar answers 401 to each request with no token or an incorrect token. Only
`GET /health` does not need it. The 401 throws `Veneer\Laravel\RenderError`, with no fallback.

Without a token, the sidecar renders for each computer that can connect to it. So it does not
start with no token on a host that is not a loopback address (`127.0.0.0/8`, `::1` or
`localhost`), for example `--host 0.0.0.0` in a container. To start it on such a host with no
token, for example on a private network that you trust, add `--allow-no-token`.

The package does not write the token to a log or into the message of an exception. The token
parameter of the `Client` constructor has `#[\SensitiveParameter]`, so a stack trace does not
show it. `var_dump()` and `print_r()` of a `Client` show `[FILTERED]` in place of the token.
`php artisan config:show veneer` shows the token: do not run it where other persons can see the
output. With an http URL, the token goes on the network as clear text: on a network that you do
not trust, put the sidecar behind HTTPS.

## Security

- Run the sidecar on a private address, for example `127.0.0.1`, and give it a token. The
  sidecar renders for each client that has its token. See [The token](#the-token). The package
  writes the HTML of the sidecar into the page as it is.
- The props are in the source of the page, in the state script or in the props script of an
  island. Each user who can see the page can read them. Send only the data that the user may
  see. Do not send a secret, a token or the data of a different user. An API resource helps you
  select the fields.
- Only the headers of `forward_headers` go to the sidecar. Do not add `cookie` or
  `authorization`: load the data in Laravel and send it as props.
- The state script and the props script of an island escape `<`, `>`, `&`, U+2028 and U+2029, so
  a prop cannot close the script. The name of an island must match
  `/^[A-Za-z][A-Za-z0-9_.-]*$/`, so it cannot close the attribute.
- The package sends a redirect only to a path on this site, and it renders only a request URL
  that is a path on this site.
- A server function answers 413 to a body over 64 KB. But for a JSON request, the global
  `TrimStrings` middleware and the CSRF middleware of Laravel read and decode the whole body
  before the route runs. So the limit of the memory is `post_max_size` and the limit of the web
  server, as for each JSON route of Laravel. Set a small body limit in the web server for
  `/_veneer/fn/`.

## Tests

```bash
composer install
vendor/bin/pest
```

`vendor/bin/pest` runs the suite `default` and needs no Node. It has unit tests, tests of the
client with `Http::fake()` and with real sockets, and feature tests through the routes of a
small app (`workbench/`) with Orchestra Testbench.

The suite `e2e` starts the real sidecar with the blog app of the tests of `@veneer-ts/ssr`
(`packages/ssr/tests/fixtures/blog-app.mjs`). A second sidecar has a token: the tests render with
the token, and get `Veneer\Laravel\RenderError` with no token and with an incorrect token:

```bash
vendor/bin/pest --testsuite=e2e
```

It needs Node 24 on the `PATH` and the built packages: run `pnpm build` in the root of the
monorepo first. `VENEER_NODE` sets the node command, and `VENEER_ROOT` sets the root of the
monorepo. The suite fails when it cannot start the sidecar.

The expected state scripts, island markup, JSON and pages are in `tests/Fixtures`. They come
from the cases of the Rails gem and the Django package, and from `stateScript()`,
`islandMarkup()`, `pageHtml()` and `JSON.stringify()` in Node. To make them again, run
`composer fixtures` and copy each string into its file. The tests also read the shared cases of
`packages/ssr/tests/fixtures/page-html.json` and `island-markup.json`.

The composer scripts `test`, `e2e` and `fixtures` run the same commands.

## Release

The release kit of the monorepo has no Packagist step. Packagist reads a package from the root
of a Git repository, so the package must go into its own repository. The plan of Scribe
(`joegaudet/scribe-laravel`, ADR 0016) is the model: a `git subtree split` of
`php/veneer-laravel` into the repository `joegaudet/veneer-laravel`, a tag, and a call to the
update API of Packagist. `.gitattributes` keeps the tests, the workbench app and
`composer.lock` out of the archive of the package.

## License

MIT. See [LICENSE](LICENSE).
