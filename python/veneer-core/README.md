# veneer-core

The Python core of [Veneer](https://ember-workbench.dev/veneer/). The name of the distribution is
`veneer-core`, and the import name is `veneer`. It has no web framework. A host loads
the data for a page and sends it as props to the Veneer render sidecar. The sidecar renders the
Ember app in Node. The host sends the HTML to the browser, with the props in a state script. The
Ember app in the browser reads the props, so it does not fetch the data again.

This package has:

- the client of the render sidecar: a sync client (only the standard library) and an async client
  (httpx),
- the state script and the markup of an island, byte-identical to `@veneer-ts/ssr`,
- the forwarded headers, the page document and the fallback,
- helpers for a plain WSGI app (`veneer.wsgi`) and a plain ASGI app (`veneer.asgi`).

`veneer-django` and `veneer-fastapi` use this package. Use it directly for a WSGI or ASGI app with
no framework, or to write an adapter for a different framework.

> Veneer is not released. Do not use this package in production yet.

## Install

The package is not on PyPI yet. Install it from the monorepo:

```bash
pip install -e python/veneer-core            # the sync client and veneer.wsgi
pip install -e 'python/veneer-core[async]'   # also the async client and veneer.asgi (httpx)
```

Start the render sidecar of `@veneer-ts/ssr` next to the Python server:

```bash
npx veneer-sidecar dist/ssr/ssr.js --port 4300 --host 127.0.0.1
```

To give the sidecar a token, see [The token](#the-token).

## The config

All the fields are optional. These are the defaults:

```python
import veneer

config = veneer.Config(
    sidecar_url="http://127.0.0.1:4300",
    token=None,
    timeout=2,
    function_timeout=12,
    forward_headers=["accept-language"],
    fallback=True,
    assets=veneer.Assets(styles=(), scripts=(), head="", body=""),
    lang=None,
    root_id=None,
    encoder=None,
)
```

- `sidecar_url`: the URL of the render sidecar. When you do not give it, the env var `VENEER_URL`
  sets it.
- `token`: the token of the sidecar. When you do not give it, the env var `VENEER_TOKEN` sets it.
  `None` or `""` gives no token. See [The token](#the-token). `repr(config)` does not show it.
- `timeout`: the time, in seconds, to wait for the sidecar for a page or an island.
- `function_timeout`: the time, in seconds, to wait for the sidecar for a call of a JS server
  function. The sidecar stops a function after 10 s, so the default is more. See
  [JS server functions](#js-server-functions).
- `forward_headers`: the request headers that go to the sidecar. The app can read only these
  headers. The config keeps the names in lower case.
- `fallback`: when the sidecar is not available, send the page with no server HTML. See
  [The fallback](#the-fallback).
- `assets`: the tags of the Ember app in the document. It is a `veneer.Assets`, or a dict with
  the same keys, for example `{"styles": ["/assets/app.css"], "scripts": ["/assets/app.js"]}`.
  See [The document](#the-document).
- `lang`: the `lang` attribute of `<html>` in the document, for example `"en"`. With `None`,
  `<html>` has no `lang`.
- `root_id`: the id of a `<div>` around the body HTML in the document. With `None`, the body HTML
  goes directly in `<body>`, and the root element of the app is `<body>`.
- `encoder`: a `json.JSONEncoder` subclass for the types in the props that JSON does not know,
  such as dates. With no encoder, such a type raises `TypeError`.

`config.client()` and `config.async_client()` give the clients of this config, and
`config.document(page)` gives the document of a page with the options of this config.

## A WSGI app

With no Veneer, a WSGI app renders a template:

```python
def app(environ, start_response):
    post = load_post(environ)
    html = render_template("post.html", post=post).encode("utf-8")
    start_response("200 OK", [("content-type", "text/html; charset=utf-8")])
    return [html]
```

With Veneer, the app loads the same data and sends it as props. The Ember app renders the page:

```python
import veneer
import veneer.wsgi

config = veneer.Config(assets={"scripts": ["/assets/app.js"]})


def app(environ, start_response):
    post = load_post(environ)
    return veneer.wsgi.render(environ, start_response, {"post": post}, config=config)
```

`veneer.wsgi.render(environ, start_response, props=None, *, status=None, config=None)` calls
`start_response` and returns the body, as a WSGI app does:

- `props` is a dict. It must be JSON (see `encoder` in [The config](#the-config)).
- The URL of the render is the path and the query of the request: `SCRIPT_NAME`, `PATH_INFO` and
  `QUERY_STRING`, with the escapes of `request.get_full_path()` of Django.
- The status of the response is the status of the sidecar. For example, it is 404 when no route
  of the app matches the URL. The `status` argument replaces it.
- The response is the document of [The document](#the-document), with the headers of the render
  result. The headers of the render result do not replace `content-type` and `content-length`.
- A redirect of the app (status 302) gives a 302 answer with the location. The location must be a
  path on this site. A different location raises `UnsafeRedirect`.
- A request URL that is not a path on this site, such as `//host/x`, gives a 404 answer. No
  request goes to the sidecar.
- When the sidecar refuses the request (4xx), `render()` raises `RenderError` with the message of
  the sidecar. This is an error of the host, so there is no fallback. A 401 also raises
  `RenderError`: the message tells that the client has no token, or that its token is incorrect.
- The default `config` is `veneer.Config()`.

## An ASGI app

`veneer.asgi` needs `veneer-core[async]`. It uses the async client, so the event loop does not stop
while the sidecar renders:

```python
import veneer
import veneer.asgi

config = veneer.Config(assets={"scripts": ["/assets/app.js"]})


async def app(scope, receive, send):
    post = await load_post(scope)
    await veneer.asgi.render(scope, send, {"post": post}, config=config)
```

`veneer.asgi.render(scope, send, props=None, *, status=None, config=None)` sends the response. It
has the same answers and the same errors as `veneer.wsgi.render()`. The URL of the render is
`scope["path"]` and `scope["query_string"]`, as `request.url` of Starlette.

## JS server functions

The sidecar runs functions only with a token (`--token-file <path>` or
`VENEER_SIDECAR_TOKEN`), because a function trusts the context that the host sends.

A server function can run in the render sidecar, in JavaScript. `veneer manifest <module>
--runtime js --out js-functions.json` writes its manifest, and `veneer-sidecar --functions
<module>` runs it. Give the path of that file to the registry:

```python
from veneer.functions import Functions

functions = Functions(js_manifest="frontend/js-functions.json")
# or: functions.load_js_manifest("frontend/js-functions.json")
```

The registry reads the file when it starts. A file that is not a correct JS manifest raises
`ManifestError`, and a name that is in the two manifests raises `ValueError`.
`python -m veneer.functions <module>` then writes one manifest with the two kinds of function.

The WSGI and ASGI helpers send a call of a JS function to the sidecar of their config:

```python
app = veneer.wsgi.functions(
    functions,
    app,
    config=config,
    context=lambda environ: {"user": current_user_id(environ)},
)
```

- The host does each check first: the Origin, the name, the content type, the size, the body and
  the args, with the schema of the JS manifest (422).
- Then it calls `context` with the environ (WSGI) or the scope (ASGI), and posts
  `{"name", "args", "context"}` to `POST /function` of the sidecar, with the token. The context
  must be a JSON object. With no `context`, it is `{}`. On ASGI, `context` can be an async
  function.
- The host gives the client the status and the body of the sidecar when they are the contract
  (200, 404, 422 or 500). Each other answer (401, 503, a refused connection, no answer in
  `function_timeout`) gives 500 `{"ok":false,"error":{"kind":"failed"}}` and one log line on the
  logger `veneer`. A context that is not a JSON object gives the same 500. No log line has the
  token.

## Server forms

A server form (`<ServerForm>` of `@veneer-ts/ember`) posts its fields as
`application/x-www-form-urlencoded` to `POST /_veneer/fn/<name>`. `veneer.wsgi.functions()` and
`veneer.asgi.functions()` serve it with the same registry:

- The Origin must be the site or one of `allowed_origins` (403). A plain HTML form cannot send
  `Veneer-Function: 1`, so a form body does not need it. Thus a page of an origin in
  `allowed_origins` can send a form post with no CORS preflight. Put only the origins that you
  trust in `allowed_origins`. Then the size (413), the form body
  (400: bad UTF-8, or a `%` that is not an escape), the name (404), the args (422) and the
  function.
- The host makes the args from the fields with the args schema of the function. A field name is a
  key path in kebab case (`post-id`, `author.name`). The fields of a list repeat. `integer`,
  `number` and `boolean` (`true` or `on`) convert from the text. An unchecked box is `false`. The
  host drops each `_veneer_` field. Then it does the schema check of a call.
- With the header `Veneer-Function: 1` (the form posts with JavaScript), the answer is the JSON
  of a call: 200, 422 or 500.
- With no header (the form posts with no JavaScript), a 200 is 303 to the path of the
  `_veneer_return` field. A 422 or a 500 is the same 303 with the form cookie: the error and
  the text of each field, in base64url JSON, for 60 s. The text of a password field is not in
  the cookie: a field whose name, at its last dot-separated part, matches
  `(^|-)password(-|$)` (`password`, `current-password`, `user.password`). On HTTP the cookie is
  `veneer-form`. On HTTPS it is `__Host-veneer-form`, with `Secure`, so a subdomain cannot set
  it. A `_veneer_return` that is not a path on this site gives `/`.
- 400, 403, 404, 413 and 415 are always JSON. `multipart/form-data` gets 415.
- The next page render reads the form cookie of its scheme (only `__Host-veneer-form` on
  HTTPS, only `veneer-form` on HTTP), sends it to the sidecar as `form` of the render request,
  puts it in the state after `props`, and deletes the cookie. The props-only answer does the
  same. A bad cookie is not used, and the answer deletes it.

A page with `Referrer-Policy: no-referrer` gets `Origin: null` on a form post (the Fetch
standard, https://fetch.spec.whatwg.org/#serializing-a-request-origin). The host refuses it
(403), so a server form does not work with no JavaScript on such a page. Use a different policy,
for example `strict-origin-when-cross-origin` (the default of the browsers).

## The document

`veneer.document(page, *, assets=None, lang=None, root_id=None, encoder=None)` gives the HTML
document of a page. `page` is a `veneer.Page`. The document has the same bytes as `pageHtml()` of
`@veneer-ts/ssr` and `Veneer.page_html` of the Ruby core gem for the same page and the same
options:

```text
<!DOCTYPE html>
<html lang="LANG">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    HEAD
    <link rel="stylesheet" href="STYLE">
    <script type="module" src="SCRIPT"></script>
    ASSETS HEAD
  </head>
  <body><div id="ROOT_ID">BODY</div>STATE ASSETS BODY</body>
</html>
```

- `HEAD` is the HTML for the `<head>` from the sidecar: the title and the meta tags. `BODY` is the
  HTML of the app. `STATE` is the state script. The `veneer` service of `@veneer-ts/ember` reads
  it.
- `assets`: a `veneer.Assets`, or a dict with its keys. Each key is optional. `styles` is the list
  of the URLs of the style sheets, `scripts` is the list of the URLs of the module scripts, `head`
  is more HTML for the end of the `<head>`, and `body` is more HTML for the end of the `<body>`,
  after the state script. For a different key or a value of a different type, `document()` and
  `veneer.Config` raise `TypeError`.
- `lang`: the `lang` attribute of `<html>`. With `None`, `<html>` has no `lang`.
- `root_id`: the id of a `<div>` around `BODY`. With `None`, `BODY` goes directly in `<body>`: the
  root element of the app is then `<body>`, as in the layout of `veneer-rails`. The default
  template of `veneer-django` uses `veneer-root`. Set the `rootElement` of the Ember app to the
  same element.
- An empty part has no line. The body is on one line, with no space between the parts.
- The attributes escape `&`, `"`, `<` and `>`. The HTML of the sidecar and of `assets.head` and
  `assets.body` goes into the page as it is: it must come from a source that you trust.

The page of the fallback is the document of a page with no head HTML and an empty body:
`veneer.document(veneer.Page(200, "", "", {"url": url, "props": props}))` gives the same bytes as
`fallbackPageHtml()` of `@veneer-ts/ssr`. To use a template of your app, write the page with
`page.head`, `page.body` and `veneer.state_script(page.state)`. The state script is
byte-identical to the tag of `stateScript()` in `@veneer-ts/ssr`.

## The fallback

The sidecar is not available when the connection fails, when it does not answer in `timeout`,
when it answers 5xx, or when its answer is not a render result. Then, with `fallback` true, the
page:

1. Has an empty head and an empty body, and the state script with the URL and the props.
2. Has status 200, or the `status` argument.
3. Logs a warning on the logger `veneer`.

The Ember app then renders in the browser from the props in the state script. With `fallback`
false, `render()` raises `Unavailable`.

## Islands

An island is one Ember component in a page that the host renders. The sidecar renders the
component on the server, and the Ember app boots the component in the browser. The module of the
sidecar must export `renderIsland` next to `render`.
`createIslandRenderer({ islands: { PostCard } })` of `@veneer-ts/ssr/ember` makes it.

```python
markup = veneer.wsgi.island(environ, "PostCard", {"post": post}, config=config)
markup = await veneer.asgi.island(scope, "PostCard", {"post": post}, config=config)
```

Each function returns the markup as a str of HTML. Put it in the page with no escape:

```text
<div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>{"post":{"title":"Hello"}}</script><div data-veneer-root><article>...</article></div></div>
```

- The name must match `^[A-Za-z][A-Za-z0-9_.-]*$`. A different name raises `ValueError`, and no
  request goes to the sidecar.
- `props` is a dict: the args of the component. Props that are not a mapping raise `TypeError`.
- When the sidecar is not available and `fallback` is true, the markup has the props and an empty
  `data-veneer-root` element, and a warning goes to the logger `veneer`. The island then renders in
  the browser.
- When the sidecar refuses the request (4xx), the function raises `RenderError`. For example, the
  sidecar answers 404 when `renderIsland` has no island with the name.

`veneer.island_markup(name, props, body)` gives the markup with no sidecar. It is byte-identical to
the markup of `islandMarkup()` in `@veneer-ts/ssr`.

## The clients

```python
import veneer
from veneer.aio import AsyncClient

client = veneer.Client("http://127.0.0.1:4300", timeout=2, encoder=None, token=None)
result = client.render("/posts/1", {"accept-language": "fr"}, {"post": {"id": 1}})
result.status, result.head, result.body, result.headers, result.state

html = client.island("PostCard", {"post": {"id": 1}}, {"accept-language": "fr"})
client.healthy()  # True when GET /health answers 200. It does not raise.

client = AsyncClient("http://127.0.0.1:4300")  # needs veneer-core[async]
result = await client.render("/posts/1", {}, {"post": {"id": 1}})
```

- `Unavailable`: the connection failed, the time passed, the sidecar answered 5xx, or the answer
  is not a render result.
- `RenderError`: the sidecar answered 4xx. The message is the message of the sidecar. For a 401,
  the message tells that the client has no token, or that its token is incorrect.

The errors are subclasses of `VeneerError`. `error.status` is the HTTP status, or `None`.

With a `token`, each request of the two clients (also `healthy()`) has the header
`Authorization: Bearer TOKEN`. A token that is not a `str` raises `TypeError`, and a token with a
character that is not visible ASCII raises `ValueError`. The clients do not read `VENEER_TOKEN`:
`config.client()` and `config.async_client()` give them the token of the config.

When the environment has the OpenTelemetry API (the package `opentelemetry-api`), each POST of
the two clients has the W3C headers `traceparent` and `tracestate` of the active context. The
sidecar then makes its span a child of the span of the host. The package has no dependency on
OpenTelemetry: with no OpenTelemetry, or with no active span, the clients send no trace header.

## The token

Give the same token to the sidecar and to the Python app. Use a token of 32 or more visible ASCII
characters, with no space, for example the output of `openssl rand -hex 32`.

- The sidecar reads the token from the file of `--token-file <path>`, or else from the env var
  `VENEER_SIDECAR_TOKEN`. There is no `--token` option: the process list shows each argument.

  ```bash
  npx veneer-sidecar dist/ssr/ssr.js --host 10.0.0.5 --token-file /run/secrets/veneer-token
  ```

- `veneer.Config()` reads the env var `VENEER_TOKEN`. You can also give the token:
  `veneer.Config(token=Path("/run/secrets/veneer-token").read_text().strip())`.

With a token, the sidecar answers 401 to each request with no token or an incorrect token. Only
`GET /health` does not need it. The 401 raises `RenderError`, with no fallback.

Without a token, the sidecar renders for each computer that can connect to it. So it does not
start with no token on a host that is not a loopback address (`127.0.0.0/8`, `::1` or
`localhost`), for example `--host 0.0.0.0` in a container. To start it on such a host with no
token, for example on a private network that you trust, add `--allow-no-token`.

The package does not write the token to a log or into the message of an error. With an http URL,
the token goes on the network as clear text: on a network that you do not trust, put the sidecar
behind HTTPS.

To write an adapter for a different framework, use the functions that the two helpers use:
`veneer.render_page(client, url, props, headers=..., fallback=..., logger=...)` gives a
`veneer.Page` (or the page of the fallback), and `veneer.render_island(...)` gives the markup of an
island. `render_page_async()` and `render_island_async()` take the async client.
`veneer.forwarded_headers(headers, names)` gives the forwarded headers, `veneer.is_path(url)` is
true for a path on this site, and `veneer.response_headers(page)` gives the headers of the page for
the response (with no `content-type` and no `content-length`).

## Security

- Run the sidecar on a private address, such as `127.0.0.1`, and give it a token. The sidecar
  renders for each client that has its token. See [The token](#the-token). The clients do not use
  the proxy of `HTTP_PROXY`.
- The props are public. They are in the page source, in the state script or in the props script of
  an island. Send only the data that the user of the request can see.
- Only the `forward_headers` go to the sidecar. Do not forward `cookie` or `authorization`:
  authentication stays in the host.
- The state script and the props script of an island escape `<`, `>`, `&`, U+2028 and U+2029, so a
  prop cannot end the script tag. The name of an island must match `^[A-Za-z][A-Za-z0-9_.-]*$`, so
  it cannot end the attribute.
- A redirect to a location that is not a path on this site is refused.

## Tests

```bash
cd python/veneer-core
python3 -m venv .venv
.venv/bin/pip install -e ".[test]"
.venv/bin/python -m pytest
```

The tests of the document read the shared cases of `pageHtml()` in
packages/ssr/tests/fixtures/page-html.json. The tests of the WSGI helper use `wsgiref`: `validator()` checks each call against PEP 3333, and
one test sends HTTP requests to `wsgiref.simple_server`. The tests of the ASGI helper use
`httpx.ASGITransport`. Each test of the clients runs with the sync client and with the async
client.

The e2e tests start the real sidecar with the blog app of the tests of `@veneer-ts/ssr`. A second
sidecar has a token: the tests render with the token, and get `RenderError` with no token and with
an incorrect token. They need
Node 24 on the `PATH` and `pnpm build` in the root of the monorepo. The default run does not select
them. Run them with:

```bash
.venv/bin/python -m pytest -m e2e
```

Lint and format the code with ruff (the `test` extra installs it):

```bash
.venv/bin/ruff check src tests
.venv/bin/ruff format --check src tests
```

`sh python/test.sh` runs the tests of the three Python packages, and `sh python/test.sh e2e` runs
their e2e tests.

## License

MIT. See [LICENSE](LICENSE).
