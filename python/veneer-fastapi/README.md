# veneer-fastapi

The FastAPI adapter of [Veneer](https://joegaudet.com/veneer/). A FastAPI route loads the data for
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

## The config

Put a `veneer.Config` in the state of the app. All the fields are optional:

```python
import veneer
from fastapi import FastAPI

app = FastAPI()
app.state.veneer = veneer.Config(
    sidecar_url="http://127.0.0.1:4300",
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

With no `app.state.veneer`, the adapter uses `veneer.Config()`: the defaults and `VENEER_URL`. A
`config` argument of `render()` or `island()` replaces the config of the app.
`veneer_fastapi.Config` is the same class as `veneer.Config`.

## A route

The examples load the data with SQLAlchemy 2.0 and an `AsyncSession`. `get_post` does what
`get_object_or_404` does in Django. `PostOut` has the public fields of a post: these are the
props.

```python
from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends, HTTPException
from pydantic import BaseModel, ConfigDict
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

engine = create_async_engine("postgresql+psycopg://app@db/app")
Session = async_sessionmaker(engine)


class Base(DeclarativeBase):
    pass


class Post(Base):
    __tablename__ = "posts"

    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str]
    author_email: Mapped[str]


class PostOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str


async def get_session() -> AsyncIterator[AsyncSession]:
    async with Session() as session:
        yield session


async def get_post(id: int, session: Annotated[AsyncSession, Depends(get_session)]) -> Post:
    post = await session.get(Post, id)
    if post is None:
        raise HTTPException(status_code=404)
    return post
```

With no Veneer, a FastAPI route renders a Jinja template:

```python
from fastapi import Request
from fastapi.templating import Jinja2Templates

templates = Jinja2Templates(directory="templates")


@app.get("/posts/{id}")
async def post_detail(request: Request, post: Annotated[Post, Depends(get_post)]):
    return templates.TemplateResponse(request, "post.html", {"post": post})
```

With Veneer, the route loads the same data and sends it as props. The Ember app renders the page:

```python
import veneer_fastapi
from fastapi import Request


@app.get("/posts/{id}")
async def post_detail(request: Request, post: Annotated[Post, Depends(get_post)]):
    return await veneer_fastapi.render(request, {"post": PostOut.model_validate(post)})
```

`await veneer_fastapi.render(request, props=None, *, status=None, config=None, templates=None,
template_name=None, context=None)`:

- `props` is a dict or a Pydantic model. `jsonable_encoder` of FastAPI encodes it, as it encodes a
  JSON response: a model becomes an object, and a date or a UUID becomes a string. A value that
  is not an object raises `TypeError`.
- The URL of the render is the path and the query of the request, as `request.url` of Starlette.
- The status of the response is the status of the sidecar. For example, it is 404 when no route
  of the app matches the URL. The `status` argument replaces it.
- The response is an `HTMLResponse` with the document of the core package (see
  [The document](#the-document)) and the headers of the render result. The headers of the render
  result do not replace `content-type` and `content-length`.
- `templates` and `template_name` render the page in a Jinja template of the app instead. See
  [The template](#the-template).
- A redirect of the app (status 302) gives a `RedirectResponse`. The location must be a path on
  this site. A different location raises `veneer.UnsafeRedirect`.
- A request URL that is not a path on this site, such as `//host/x`, raises
  `HTTPException(404)`. No request goes to the sidecar.
- When the sidecar refuses the request (4xx), `render()` raises `RenderError` with the message of
  the sidecar. This is an error of the host, so there is no fallback.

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

## The template

To render the page in a Jinja template of the app, give `templates` and `template_name`.
`context` adds values to the context of the template:

```python
templates = Jinja2Templates(directory="templates")


@app.get("/posts/{id}")
async def post_detail(request: Request, post: Annotated[Post, Depends(get_post)]):
    props = {"post": PostOut.model_validate(post)}
    return await veneer_fastapi.render(
        request, props, templates=templates, template_name="page.html", context={"post": post}
    )
```

This `page.html` is the document of the core package with `root_id="veneer-root"`, and the
assets of the app:

```jinja
<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    {{ veneer_head }}
    <link rel="stylesheet" href="{{ url_for('static', path='app.css') }}">
  </head>
  <body><div id="veneer-root">{{ veneer_body }}</div>{{ veneer_state }}<script type="module" src="{{ url_for('static', path='app.js') }}"></script></body>
</html>
```

- `veneer_head` is the HTML for the `<head>`: the title and the meta tags.
- `veneer_body` is the HTML of the app. Set the `rootElement` of the Ember app to `#veneer-root`.
- `veneer_state` is the state script. The `veneer` service of `@veneer-ts/ember` reads it.
- The three values are `Markup`, so Jinja does not escape them. They replace the same names in
  `context`.
- `TemplateResponse` puts the request in the context. Thus `url_for()` and `veneer_island()`
  work in the template.
- In the fallback, the template gets an empty `veneer_head` and `veneer_body`, and the state
  script with the URL and the props.
- Give `templates` and `template_name` together. One of them alone, or `context` with no
  template, raises `TypeError`.

To write the state script in a template of your own, use
`veneer_fastapi.state_script({"url": url, "props": props})`. `jsonable_encoder` encodes the
props. The tag is byte-identical to the tag of `stateScript()` in `@veneer-ts/ssr`.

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
async def post_detail(request: Request, post: Annotated[Post, Depends(get_post)]):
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

`veneer_fastapi.island_markup(name, props, body)` gives the markup with no sidecar, as `Markup`.
It is byte-identical to the markup of `islandMarkup()` in `@veneer-ts/ssr`.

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

## The client

The config gives the clients of the core package. They call the sidecar directly:

```python
import veneer

client = veneer.Config(sidecar_url="http://127.0.0.1:4300").async_client()

result = await client.render("/posts/1", {"accept-language": "fr"}, {"post": {"id": 1}})
result.status, result.head, result.body, result.headers, result.state

html = await client.island("PostCard", {"post": {"id": 1}}, {"accept-language": "fr"})
# '<div data-veneer-island="PostCard">...</div>', a str

await client.healthy()  # True when GET /health answers 200. It does not raise.
```

- `Unavailable`: the connection failed, the time passed, the sidecar answered 5xx, or the answer
  is not a render result.
- `RenderError`: the sidecar answered 4xx. The message is the message of the sidecar.

The two errors are subclasses of `VeneerError`. `config.client()` gives the sync client
(`veneer.Client`), with the same methods and no `await`.

## Security

- Run the sidecar on a private address only, such as `127.0.0.1`. The sidecar trusts the host: it
  does not authenticate a request. The clients do not use the proxy of `HTTP_PROXY`.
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
The e2e tests start the real sidecar with the blog app of the tests of `@veneer-ts/ssr`. They need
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
