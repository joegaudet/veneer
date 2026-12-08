# veneer-fastapi

The FastAPI adapter of [Veneer](https://ember-workbench.dev/veneer/). A FastAPI route loads the data for
a page and sends it as props to the Veneer render sidecar. The sidecar renders the Ember app in
Node. The route sends the HTML to the browser, with the props in a state script. The Ember app in
the browser reads the props, so it does not fetch the data again.

The adapter uses the core package `veneer-core` (python/veneer-core, import name `veneer`) and
its async client (httpx), so the event loop does not stop while the sidecar renders.

> Veneer is not released. Do not use this package in production yet.

## Install

The package is not on PyPI yet. Install it from the monorepo, with the core package:

```bash
pip install -e 'python/veneer-core[async]' -e python/veneer-fastapi
```

Start the render sidecar of `@veneer-ts/ssr` next to the FastAPI server:

```bash
npx veneer-sidecar dist/ssr/ssr.js --port 4300 --host 127.0.0.1
```

To give the sidecar a token, see [The token](#the-token).

## The config

Put a `veneer.Config` in the state of the app. All the fields are optional:

```python
import os

import veneer
from fastapi import FastAPI

app = FastAPI()
app.state.veneer = veneer.Config(
    sidecar_url="http://127.0.0.1:4300",
    token=os.environ.get("VENEER_TOKEN"),
    timeout=2,
    forward_headers=["accept-language"],
    fallback=True,
    assets={"styles": ["/assets/app.css"], "scripts": ["/assets/app.js"]},
    lang="en",
    root_id=None,
)
```

- `sidecar_url`: the URL of the render sidecar. When you do not give it, the env var `VENEER_URL`
  sets it. The default is `http://127.0.0.1:4300`.
- `token`: the token of the sidecar. When you do not give it, the env var `VENEER_TOKEN` sets it.
  `None` or `""` gives no token. See [The token](#the-token).
- `timeout`: the time, in seconds, to wait for the sidecar. The default is 2.
- `forward_headers`: the request headers that go to the sidecar. The app can read only these
  headers. The default is `["accept-language"]`.
- `fallback`: when the sidecar is not available, send the page with no server HTML. The default
  is true. See [The fallback](#the-fallback).
- `assets`: the tags of the Ember app in the document: a `veneer.Assets`, or a dict with the keys
  `styles`, `scripts`, `head` and `body`. The default has no tags. See
  [The document](#the-document).
- `lang`: the `lang` attribute of `<html>`. The default is `None`: `<html>` has no `lang`.
- `root_id`: the id of a `<div>` around the body HTML. The default is `None`: the body HTML goes
  directly in `<body>`, and the root element of the app is `<body>`.

With no `app.state.veneer`, the adapter uses `veneer.Config()`: the defaults, `VENEER_URL` and
`VENEER_TOKEN`. A
`config` argument of `render()` or `island()` replaces the config of the app.
`veneer_fastapi.Config` is the same class as `veneer.Config`.

## A route

With no Veneer, a FastAPI route renders a Jinja template:

```python
from fastapi import Request
from fastapi.templating import Jinja2Templates

templates = Jinja2Templates(directory="templates")


@app.get("/posts/{id}")
async def post_detail(request: Request, id: int):
    post = await load_post(id)
    return templates.TemplateResponse(request, "post.html", {"post": post})
```

With Veneer, the route loads the same data and sends it as props. The Ember app renders the page:

```python
import veneer_fastapi
from fastapi import Request


@app.get("/posts/{id}")
async def post_detail(request: Request, id: int):
    post = await load_post(id)
    return await veneer_fastapi.render(request, {"post": PostOut.model_validate(post)})
```

`await veneer_fastapi.render(request, props=None, *, status=None, config=None)`:

- `props` is a dict or a Pydantic model. `jsonable_encoder` of FastAPI encodes it, as it encodes a
  JSON response: a model becomes an object, and a date or a UUID becomes a string. A value that
  is not an object raises `TypeError`.
- The URL of the render is the path and the query of the request, as `request.url` of Starlette.
- The status of the response is the status of the sidecar. For example, it is 404 when no route
  of the app matches the URL. The `status` argument replaces it.
- The response is an `HTMLResponse` with the document of the core package (see
  [The document](#the-document)) and the headers of the render result. The headers of the render
  result do not replace `content-type` and `content-length`.
- A redirect of the app (status 302) gives a `RedirectResponse`. The location must be a path on
  this site. A different location raises `veneer.UnsafeRedirect`.
- A request URL that is not a path on this site, such as `//host/x`, raises
  `HTTPException(404)`. No request goes to the sidecar.
- When the sidecar refuses the request (4xx), `render()` raises `RenderError` with the message of
  the sidecar. This is an error of the host, so there is no fallback. A 401 also raises
  `RenderError`: the message tells that the client has no token, or that its token is incorrect.

## JS server functions

The sidecar runs functions only with a token (`--token-file <path>` or
`VENEER_SIDECAR_TOKEN`), because a function trusts the context that the host sends.

A server function can run in the render sidecar, in JavaScript (`veneer-sidecar --functions
<module>`). Load its manifest (`veneer manifest <module> --runtime js`) before you make the
router:

```python
from veneer_fastapi import Config, functions

functions.load_js_manifest("frontend/js-functions.json")
app.include_router(
    functions.router(
        config=Config(function_timeout=12),
        context=lambda request: {"user": request.session.get("user_id")},
    )
)
```

- A bad file raises `ManifestError`, and a name that is also a Python function raises
  `ValueError`. `python -m veneer.functions <module>` writes one manifest with the two kinds of
  function.
- The route does each check first (the Origin, the name, the content type, the size, the body and
  the args, with the schema of the JS manifest). Then it calls `context` with the request (a sync
  or an async function; with no `context`, the context is `{}`), and posts
  `{"name", "args", "context"}` to `POST /function` of the sidecar of `config`, with its token.
- The route gives the client the status and the body of the sidecar when they are the contract
  (200, 404, 422 or 500). Each other answer (401, 503, a refused connection, no answer in
  `function_timeout`) and a context that is not a JSON object give 500
  `{"ok":false,"error":{"kind":"failed"}}` and one log line on the logger `veneer`, with no token.

## Server forms

A server form (`<ServerForm>` of `@veneer-ts/ember`) posts its fields as
`application/x-www-form-urlencoded` to the route of the function. The router of
`functions.router()` serves it:

- The Origin must be the site or one of `allowed_origins` (403). A plain HTML form cannot send
  `Veneer-Function: 1`, so a form body does not need it. Thus a page of an origin in
  `allowed_origins` can send a form post with no CORS preflight. Put only the origins that you
  trust in `allowed_origins`. Then the size (413), the form body
  (400: bad UTF-8, or a `%` that is not an escape), the name (404), the args (422), and then the
  dependencies and the function.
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

The core package writes the document with `veneer.document()`. It has the same bytes as
`pageHtml()` of `@veneer-ts/ssr` for the same page and the same options:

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

- `HEAD` is the HTML for the `<head>` from the sidecar: the title and the meta tags.
- `BODY` is the HTML of the app. With no `root_id`, it goes directly in `<body>`. Set the
  `rootElement` of the Ember app to the root element: `<body>`, or `#ROOT_ID`.
- `STATE` is the state script. The `veneer` service of `@veneer-ts/ember` reads it. It is
  byte-identical to the tag of `stateScript()` in `@veneer-ts/ssr`.
- `STYLE` and `SCRIPT` are the URLs of `assets.styles` and `assets.scripts`. A module script runs
  after the state script is in the page. `ASSETS HEAD` and `ASSETS BODY` are `assets.head` and
  `assets.body`, as they are.
- An empty part has no line.

See "The document" in python/veneer-core/README.md.

## The fallback

The sidecar is not available when the connection fails, when it does not answer in `timeout`,
when it answers 5xx, or when its answer is not a render result. Then, with `fallback` true,
`render()`:

1. Answers the document with an empty head and an empty body, and the state script with the URL
   and the props.
2. Uses status 200, or the `status` argument.
3. Logs a warning on the logger `veneer_fastapi`.

The Ember app then renders in the browser from the props in the state script. With `fallback`
false, `render()` raises `Unavailable`.

## Islands

An island is one Ember component in a page that FastAPI renders. The sidecar renders the
component on the server, and the Ember app boots the component in the browser. An island does not
use the Ember router. Thus a page can have Jinja templates and one or more islands.

The module of the sidecar must export `renderIsland` next to `render`.
`createIslandRenderer({ islands: { PostCard } })` of `@veneer-ts/ssr/ember` makes it.

In a route, await the markup and give it to the template:

```python
@app.get("/posts/{id}")
async def post_detail(request: Request, id: int):
    post = await load_post(id)
    card = await veneer_fastapi.island(request, "PostCard", {"post": PostOut.model_validate(post)})
    return templates.TemplateResponse(request, "post.html", {"post": post, "card": card})
```

```jinja
<h1>{{ post.title }}</h1>
{{ card }}
```

`await veneer_fastapi.island(request, name, props=None, *, config=None)` returns the markup as
`Markup`, so Jinja does not escape it:

- `name` is the name of the island in `renderIsland`, for example `"PostCard"`. The name must
  match `^[A-Za-z][A-Za-z0-9_.-]*$`. A different name raises `ValueError`, and no request goes to
  the sidecar.
- `props` is a dict or a Pydantic model: the args of the component. `jsonable_encoder` encodes
  it.
- The sidecar gets the `forward_headers` of the request, the name and the props.
- When the sidecar is not available and `fallback` is true, the markup has the props and an empty
  `data-veneer-root` element, and a warning goes to the logger `veneer_fastapi`. The island then
  renders in the browser. With `fallback` false, `island()` raises `Unavailable`.
- When the sidecar refuses the request (4xx), `island()` raises `RenderError`. For example, the
  sidecar answers 404 when `renderIsland` has no island with the name.

### The Jinja global

`veneer_fastapi.install(templates)` adds the global `veneer_island` to the Jinja environment of
`Jinja2Templates` (or of a `jinja2.Environment`):

```python
templates = Jinja2Templates(directory="templates")
veneer_fastapi.install(templates)
```

```jinja
<h1>{{ post.title }}</h1>
{{ veneer_island("PostCard", props) }}
```

- The global takes the request from the context. `TemplateResponse(request, ...)` puts it there.
  A template with no request raises `ValueError`.
- `TemplateResponse` renders the template with no `await`. Thus in this environment the global
  uses the sync client: it blocks until the sidecar answers. In an `async def` route, this stops
  the event loop for that time. Use `await island()` in the route, as above, or a `def` route.
- In a `jinja2.Environment` with `enable_async=True`, the global uses the async client, and
  `await template.render_async(request=request, ...)` awaits it.

## The token

Give the same token to the sidecar and to FastAPI. Use a token of 32 or more visible ASCII
characters, with no space, for example the output of `openssl rand -hex 32`.

- The sidecar reads the token from the file of `--token-file <path>`, or else from the env var
  `VENEER_SIDECAR_TOKEN`. There is no `--token` option: the process list shows each argument.

  ```bash
  npx veneer-sidecar dist/ssr/ssr.js --host 10.0.0.5 --token-file /run/secrets/veneer-token
  ```

- `veneer.Config()` reads the env var `VENEER_TOKEN`, or you give it `token=...`. `repr()` of the
  config does not show it.

With a token, each request to the sidecar has the header `Authorization: Bearer TOKEN`. The
sidecar answers 401 to each request with no token or an incorrect token. Only `GET /health` does
not need it. The 401 raises `RenderError`, with no fallback.

Without a token, the sidecar renders for each computer that can connect to it. So it does not
start with no token on a host that is not a loopback address (`127.0.0.0/8`, `::1` or
`localhost`), for example `--host 0.0.0.0` in a container. To start it on such a host with no
token, for example on a private network that you trust, add `--allow-no-token`.

The package does not write the token to a log or into the message of an error. With an http URL,
the token goes on the network as clear text: on a network that you do not trust, put the sidecar
behind HTTPS.

## Security

- Run the sidecar on a private address, such as `127.0.0.1`, and give it a token. The sidecar
  renders for each client that has its token. See [The token](#the-token). The clients do not use
  the proxy of `HTTP_PROXY`.
- The props are public. They are in the page source, in the state script or in the props script of
  an island. Send only the data that the user of the request can see. Use a model with the public
  fields, not the full database row.
- Only the `forward_headers` go to the sidecar. Do not forward `cookie` or `authorization`:
  authentication stays in FastAPI.
- The state script and the props script of an island escape `<`, `>`, `&`, U+2028 and U+2029, so a
  prop cannot end the script tag.
- A redirect to a location that is not a path on this site is refused.

## Tests

```bash
cd python/veneer-fastapi
python3 -m venv .venv
.venv/bin/pip install -e '../veneer-core[async]' -e ".[test]"
.venv/bin/python -m pytest
```

The tests use the `TestClient` of FastAPI and a fake sidecar: a real HTTP server on `127.0.0.1`.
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
