# veneer-django

The Django adapter of [Veneer](https://ember-workbench.dev/veneer/). A Django view loads the data for
a page and sends it as props to the Veneer render sidecar. The sidecar renders the Ember app in
Node. The view sends the HTML to the browser, with the props in a state script. The Ember app in
the browser reads the props, so it does not fetch the data again.

The package uses the core package `veneer-core` (python/veneer-core, import name `veneer`): the
client of the sidecar, the state script, the markup of an island, the page document and the
fallback. This package gives the settings, the
request, the response and the templates of Django.

> Veneer is not released. Do not use this package in production yet.

## Install

The package is not on PyPI yet. Install it from the monorepo, with the core package:

```bash
pip install -e python/veneer-core -e python/veneer-django
```

Add the app to `INSTALLED_APPS`. Django then finds the template `veneer/page.html`:

```python
INSTALLED_APPS = [
    # ...
    "veneer_django",
]
```

Start the render sidecar of `@veneer-ts/ssr` next to the Django server:

```bash
npx veneer-sidecar dist/ssr/ssr.js --port 4300 --host 127.0.0.1
```

To give the sidecar a token, see [The token](#the-token).

## Settings

All the keys are optional. These are the defaults:

```python
VENEER = {
    "SIDECAR_URL": "http://127.0.0.1:4300",
    "TOKEN": None,
    "TIMEOUT": 2,
    "FORWARD_HEADERS": ["accept-language"],
    "FALLBACK": True,
    "TEMPLATE": "veneer/page.html",
    "JS_FUNCTIONS_MANIFEST": None,
    "FUNCTION_CONTEXT": None,
    "FUNCTION_TIMEOUT": 12,
}
```

- `SIDECAR_URL`: the URL of the render sidecar. When `VENEER` has no `SIDECAR_URL`, the env var
  `VENEER_URL` sets it.
- `TOKEN`: the token of the sidecar. When `VENEER` has no `TOKEN`, the env var `VENEER_TOKEN`
  sets it. `None` or `""` gives no token. See [The token](#the-token).
- `TIMEOUT`: the time, in seconds, to wait for the sidecar.
- `FORWARD_HEADERS`: the request headers that go to the sidecar. The app can read only these
  headers. The names go in lower case.
- `FALLBACK`: when the sidecar is not available, send the page with no server HTML. See
  [The fallback](#the-fallback).
- `TEMPLATE`: the template of the page.
- `JS_FUNCTIONS_MANIFEST`: the path of the JS manifest (`veneer manifest <module> --runtime js`):
  the server functions that the sidecar runs. The app reads the file when it starts. A bad file
  raises `ManifestError`, and a name that is also a Python function raises `ValueError`.
  `manage.py veneer_functions` writes one manifest with the two kinds of function.
- `FUNCTION_CONTEXT`: a callable, or the dotted path of a callable, that gets the request and
  gives the context of a JS function: a JSON object, for example `{"user": request.user.pk}`.
  `None` gives `{}`.
- `FUNCTION_TIMEOUT`: the time, in seconds, to wait for the sidecar for a call of a JS function.
  The sidecar stops a function after 10 s, so the default is more.

A call of a JS function gets each check of the view first: the CSRF token, the name, the content
type, the size, the body and the args (422, with the schema of the JS manifest). Then the view
posts `{"name", "args", "context"}` to `POST /function` of the sidecar, with the token. It gives
the client the status and the body of the sidecar when they are the contract (200, 404, 422 or
500). Each other answer, and a context that is not a JSON object, gives 500
`{"ok":false,"error":{"kind":"failed"}}` and one log line on the logger `veneer`, with no token.

An unknown key raises `ImproperlyConfigured`.

## Server forms

A server form (`<ServerForm>` of `@veneer-ts/ember`) posts its fields as
`application/x-www-form-urlencoded` to the URL of `functions_view`:

- The page render sends `csrf` (`{"field": "csrfmiddlewaretoken", "token": ...}`) in the render
  request, and puts `csrf` (the token) and `csrfField` in the state. The form writes the token
  in the hidden field `csrfmiddlewaretoken`, the field of Django.
- The view checks the size (413) and the form body (400: bad UTF-8, or a `%` that is not an
  escape), then the Origin and the CSRF token with `CsrfViewMiddleware` (403). A form body
  does not need `Veneer-Function: 1`, so a page of an origin in `CSRF_TRUSTED_ORIGINS` can send
  a form post with no CORS preflight. It still needs the CSRF token. The token comes
  from the `X-CSRF-Token` header, else from the last `csrfmiddlewaretoken` field. Then the name
  (404), the args (422) and the function.
- The host makes the args from the fields with the args schema of the function. A field name is a
  key path in kebab case (`post-id`, `author.name`). The fields of a list repeat. `integer`,
  `number` and `boolean` (`true` or `on`) convert from the text. An unchecked box is `false`. The
  host drops each `_veneer_` field and the field `csrfmiddlewaretoken`. Then it does the schema
  check of a call.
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

## A view

With no Veneer, a Django view renders a Django template:

```python
from django.shortcuts import get_object_or_404, render


def post_detail(request, id):
    post = get_object_or_404(Post, id=id)
    return render(request, "blog/post.html", {"post": post})
```

With Veneer, the view loads the same data and sends it as props. The Ember app renders the page:

```python
import veneer_django
from django.shortcuts import get_object_or_404


def post_detail(request, id):
    post = get_object_or_404(Post, id=id)
    return veneer_django.render(request, {"post": PostSerializer(post).data})
```

`veneer_django.render(request, props=None, *, status=None, template_name=None, context=None)`:

- `props` is a dict. `DjangoJSONEncoder` encodes it, so dates, decimals and UUIDs become strings.
- The URL of the render is `request.get_full_path()`: the path and the query.
- The status of the response is the status of the sidecar. For example, it is 404 when no route
  of the app matches the URL. The `status` argument replaces it.
- `template_name` replaces the setting `TEMPLATE`. `context` adds values to the context of the
  template.
- The headers of the render result go into the response.
- A redirect of the app (status 302) gives an `HttpResponseRedirect`. The location must be a path
  on this site. A different location raises `DisallowedRedirect`.
- A request URL that is not a path on this site, such as `//host/x`, raises `Http404`.
- When the sidecar refuses the request (4xx), `render()` raises `RenderError` with the message of
  the sidecar. This is an error of the host, so there is no fallback. A 401 also raises
  `RenderError`: the message tells that the client has no token, or that its token is incorrect.

## The template

This is the default template, `veneer/page.html`:

```django
{# The default page of Veneer: the document of veneer.document(). See the README: "The template". #}<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    {% block head %}{{ veneer_head }}{% endblock %}
  </head>
  <body><div id="veneer-root">{{ veneer_body }}</div>{{ veneer_state }}{% block scripts %}{% endblock %}</body>
</html>
```

For a page with head HTML, the template gives the same bytes as `veneer.document(page,
root_id="veneer-root")` of the core package, and as `pageHtml()` of `@veneer-ts/ssr` with
`rootId: "veneer-root"`. (With no head HTML, as in the fallback, the `<head>` has a line with only
spaces.)

- `veneer_head` is the HTML for the `<head>`: the title and the meta tags.
- `veneer_body` is the HTML of the app. Set the `rootElement` of the Ember app to `#veneer-root`.
  Veneer v1 has no rehydration: the app in the browser renders again and replaces this HTML.
- `veneer_state` is the state script. The `veneer` service of `@veneer-ts/ember` reads it.

The three values are safe HTML. They replace the same names in `context`. Extend the template to
add the style sheets and the scripts of the Ember app. Keep `{{ block.super }}` in the head block:

```django
{% extends "veneer/page.html" %}
{% load static %}
{% block head %}{{ block.super }}<link rel="stylesheet" href="{% static 'app.css' %}">{% endblock %}
{% block scripts %}<script type="module" src="{% static 'app.js' %}"></script>{% endblock %}
```

To write a page with no default template, use the same three names, or write the state script
with `veneer_django.state_script({"url": url, "props": props})`. The tag is byte-identical to the
tag of `stateScript()` in `@veneer-ts/ssr`.

Note: the root `pnpm format` of the monorepo runs Prettier on HTML files. Prettier changes the
bytes of the template, and it can move a Django tag to two lines, which Django cannot read. Thus
`src/.prettierrc.yaml` sets `requirePragma: true`: Prettier does not format the files in `src`.

## The fallback

The sidecar is not available when the connection fails, when it does not answer in `TIMEOUT`,
when it answers 5xx, or when its answer is not a render result. Then, with `FALLBACK` true,
`render()`:

1. Renders the same template with an empty `veneer_head` and `veneer_body`, and the state script
   with the URL and the props.
2. Uses status 200, or the `status` argument.
3. Logs a warning on the logger `veneer_django`.

The Ember app then renders in the browser from the props in the state script. With `FALLBACK`
false, `render()` raises `Unavailable`.

## Islands

An island is one Ember component in a page that Django renders. The sidecar renders the
component on the server, and the Ember app boots the component in the browser. An island does not
use the Ember router. Thus a page can have Django templates and one or more islands.

The module of the sidecar must export `renderIsland` next to `render`.
`createIslandRenderer({ islands: { PostCard } })` of `@veneer-ts/ssr/ember` makes it.

Write an island in a template with the tag `veneer_island` of the library `veneer`:

```django
{% load veneer %}
<h1>{{ post.title }}</h1>
{% veneer_island "PostCard" props %}
```

The view gives the props in the context, and renders the template with the request:

```python
from django.shortcuts import get_object_or_404, render


def post_detail(request, id):
    post = get_object_or_404(Post, id=id)
    props = {"post": PostSerializer(post).data}
    return render(request, "blog/post.html", {"post": post, "props": props})
```

`{% veneer_island name props %}`:

- `name` is the name of the island in `renderIsland`, for example `"PostCard"`. The name must
  match `^[A-Za-z][A-Za-z0-9_.-]*$`. A different name raises `ValueError`, and no request goes to
  the sidecar.
- `props` is a dict: the args of the component. `DjangoJSONEncoder` encodes it. With no `props`,
  the component gets an empty object.
- The tag takes the request from the context. A template with no request raises `ValueError`.

In Python code, use `veneer_django.island(request, name, props=None)`. It returns the markup as
safe HTML. The sidecar gets the `FORWARD_HEADERS` of the request, the name and the props:
`POST /island` with `{"name": "PostCard", "props": {...}, "headers": {...}}`.

The markup is on one line. It has the props and the server HTML of the component:

```text
<div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>{"post":{"title":"Hello"}}</script><div data-veneer-root><article>...</article></div></div>
```

The props script has the same escapes as the state script. In the browser,
`bootIslands({ islands: { PostCard }, owner })` of `@veneer-ts/ember` finds each island, reads its
props and renders the component into the `data-veneer-root` element. The component replaces the
server HTML.

`veneer_django.island_markup(name, props, body)` gives the markup with no sidecar. It is
byte-identical to the markup of `islandMarkup()` in `@veneer-ts/ssr`.

### The fallback of an island

When the sidecar is not available (for the causes in [The fallback](#the-fallback)), with
`FALLBACK` true, the tag and `island()`:

1. Give the markup with the props and an empty `data-veneer-root` element.
2. Log a warning on the logger `veneer_django`.

```text
<div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>{"post":{"title":"Hello"}}</script><div data-veneer-root></div></div>
```

The Ember app then renders the island in the browser from the props. The status of the page does
not change. With `FALLBACK` false, the tag and `island()` raise `Unavailable`.

When the sidecar refuses the request (4xx), the tag and `island()` raise `RenderError`. For
example, the sidecar answers 404 when `renderIsland` has no island with the name. There is no
fallback: this is an error of the host.

## The client

`veneer_django.client` calls the sidecar directly:

```python
from veneer_django import client

result = client.render("/posts/1", {"accept-language": "fr"}, {"post": {"id": 1}})
result.status, result.head, result.body, result.headers, result.state

html = client.island("PostCard", {"post": {"id": 1}}, {"accept-language": "fr"})
# '<div data-veneer-island="PostCard">...</div>', a str

client.healthy()  # True when GET /health answers 200. It does not raise.
```

- `Unavailable`: the connection failed, the time passed, the sidecar answered 5xx, or the answer
  is not a render result.
- `RenderError`: the sidecar answered 4xx. The message is the message of the sidecar. For a 401,
  the message tells that the client has no token, or that its token is incorrect.

The two errors are subclasses of `VeneerError`. `error.status` is the HTTP status, or `None`.
`island()` raises `ValueError` for a bad name and `TypeError` for props that are not a mapping.
Then it sends no request.

The errors and `Result` are the classes of the core package (`veneer.Unavailable`, and so on).
`client.from_settings()` gives the client of the core package (`veneer.Client`) with the URL, the
token and the timeout of the setting `VENEER`, and `DjangoJSONEncoder`.

## The token

Give the same token to the sidecar and to Django. Use a token of 32 or more visible ASCII
characters, with no space, for example the output of `openssl rand -hex 32`.

- The sidecar reads the token from the file of `--token-file <path>`, or else from the env var
  `VENEER_SIDECAR_TOKEN`. There is no `--token` option: the process list shows each argument.

  ```bash
  npx veneer-sidecar dist/ssr/ssr.js --host 10.0.0.5 --token-file /run/secrets/veneer-token
  ```

- Django reads the env var `VENEER_TOKEN`, or the key `TOKEN` of the setting `VENEER`. Do not
  write the token in `settings.py`: read it from the env or from a file of secrets.

With a token, each request to the sidecar (also `healthy()`) has the header
`Authorization: Bearer TOKEN`. The sidecar answers 401 to each request with no token or an
incorrect token. Only `GET /health` does not need it. The 401 raises `RenderError`, with no
fallback.

Without a token, the sidecar renders for each computer that can connect to it. So it does not
start with no token on a host that is not a loopback address (`127.0.0.0/8`, `::1` or
`localhost`), for example `--host 0.0.0.0` in a container. To start it on such a host with no
token, for example on a private network that you trust, add `--allow-no-token`.

The package does not write the token to a log or into the message of an error. The debug page of
Django shows `********************` in place of the value of a setting key with `TOKEN` in its
name, so it does not show `VENEER["TOKEN"]`. With an http URL, the token goes on the network as
clear text: on a network that you do not trust, put the sidecar behind HTTPS.

## Security

- Run the sidecar on a private address, such as `127.0.0.1`, and give it a token. The sidecar
  renders for each client that has its token. See [The token](#the-token). The client does not
  use the proxy of `HTTP_PROXY`.
- The props are public. They are in the page source, in the state script or in the props script
  of an island. Send only the data that the user of the request can see. Use a serializer with
  the public fields, not the full model.
- Only the `FORWARD_HEADERS` go to the sidecar. Do not forward `cookie` or `authorization`:
  authentication stays in Django.
- The state script and the props script of an island escape `<`, `>`, `&`, U+2028 and U+2029, so
  a prop cannot end the script tag. The name of an island must match `^[A-Za-z][A-Za-z0-9_.-]*$`,
  so it cannot end the attribute.
- A redirect to a location that is not a path on this site is refused.

## Tests

```bash
cd python/veneer-django
python3 -m venv .venv
.venv/bin/pip install -e ../veneer-core -e ".[test]"
.venv/bin/python -m pytest
```

The e2e tests start the real sidecar with the blog app of the tests of `@veneer-ts/ssr`. A second
sidecar has a token: the tests render with the token, and get `RenderError` with no token and with
an incorrect token. They need
Node 24 on the `PATH` and `pnpm build` in the root of the monorepo. The default run does not
select them. Run them with:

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
