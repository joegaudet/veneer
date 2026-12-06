# @veneer-ts/ssr

Server rendering for [Veneer](https://joegaudet.com/veneer/). The host (Rails, Django or Node)
loads the data for a page and sends it to the renderer as props. The renderer runs the Ember
app in Node and answers with the rendered page. The app does not fetch the data again.

> Veneer is not released. Do not use this package in production yet.

## The contract

The contract is JSON, so a Ruby or Python host can send it.

- `RenderRequest`: `{ url, headers, props }`. `url` is a path on the site. Each header name is
  in lower case. `props` is the data that the host loaded for the page.
- `RenderResult`: `{ status, head, body, headers, state }`. `headers` has `location` after a
  redirect (status 302). `state` is `{ url, props }`: put it in the page with `stateScript()`,
  so that the app in the browser starts from the same props.
- `parseRenderRequest(value)` returns a `RenderRequest`, or throws a `RenderRequestError` that
  names the bad field.
- `IslandRequest`: `{ name, props, headers }`. `IslandResult`: `{ status, html }`.
  `parseIslandRequest(value)` is the trust boundary of an island request, as
  `parseRenderRequest` is for a page. See [Islands](#islands).

## The Ember renderer

```js
// app/ssr.js: the entry of the Vite SSR build, or a module that Node runs as it is.
import { createEmberRenderer } from '@veneer-ts/ssr/ember'
import App from './app'

export const render = createEmberRenderer({
  app: () => App.create({ autoboot: false }),
})
```

The renderer boots the app one time. For each request it builds an instance with its own
SimpleDOM document, visits the URL and serializes the head and the body. It follows each
redirect. A URL that no route recognizes gives status 404. A route can set the status: the
request is at `veneer:request` in the owner, and `@veneer-ts/ember` reads it for you.

`RenderResult.head` has each tag that the app writes into `document.head` during the render.
The `<Head>` component of `@veneer-ts/ember` writes the title, the meta tags and the link tags
there.

### Rehydration (`rehydrate: true`)

```js
export const render = createEmberRenderer({ app: createApp, rehydrate: true })
```

With `rehydrate: true`, the renderer boots each instance with `_renderMode: 'serialize'`. The
body then has the serialization markers of Glimmer (comments such as `<!--%+b:0%-->`). In the
browser, `visitWithRehydration()` of `@veneer-ts/ember` boots the app against this DOM and keeps
each node. The README of `@veneer-ts/ember` has the browser side.

- Without Veneer: the browser app renders the page again, and replaces the server HTML.
- With Veneer: the browser app takes over the server DOM. Each node of the server stays the
  same node, and the app is live on it.

`_renderMode` is a private API of ember-source. Veneer supports it on ember-source 7.4.x only:
see "The pin of the rehydration shim" in the README of `@veneer-ts/ember`. Without the option,
the body has no markers, and the bytes are the same as before.

## Islands

An island is one Ember component in a page that Rails or Django renders. The host renders its
own page, and asks the sidecar for the HTML of each island. The browser boots each island with
`bootIslands()` of `@veneer-ts/ember`. An island has no Ember router.

- Without Veneer: the Rails or Django page has an empty element, and the component renders in
  the browser only. The first paint and the search engines do not see it.
- With Veneer: the page has the server HTML of the component, and the props in the page.

### The markup

Each host writes the same bytes:

```html
<div data-veneer-island="NAME">
  <script type="application/json" data-veneer-props>
    PROPS
  </script>
  <div data-veneer-root>BODY</div>
</div>
```

- `NAME` matches `ISLAND_NAME` (`/^[A-Za-z][A-Za-z0-9_.-]*$/`). Each implementation refuses a
  different name, so the name needs no escape.
- `PROPS` is the JSON of the props object, with the escapes of `stateScript()` (`<`, `>`, `&`,
  U+2028 and U+2029).
- `BODY` is the server HTML of the component, or empty when the host falls back.

`islandMarkup({ name, props, body })` is the reference implementation. It throws a `TypeError`
for a bad name, or for props that are not an object. `Veneer.island_markup` (Ruby) and
`veneer_django.island_markup` (Python) give the same bytes.
`tests/fixtures/island-markup.json` has the shared cases. JavaScript puts the integer keys of
an object first (`{"b":1,"1":2}` gives `{"1":2,"b":1}`). The fixtures do not use such keys.

### The island renderer

```js
// app/ssr.js
import { createEmberRenderer, createIslandRenderer } from '@veneer-ts/ssr/ember'
import PostCard from './components/post-card'

export const render = createEmberRenderer({ app: createApp })
export const renderIsland = createIslandRenderer({ islands: { PostCard }, app: createApp })
```

- `createIslandRenderer({ islands, app? })` renders the named component with the props as its
  args into a SimpleDOM element. It returns `{ status: 200, html }` with the full markup.
- With `app`, the renderer boots the app one time, and makes an app instance for each request,
  so a component can use services. Without `app`, each request gets a new empty owner: enough
  for a component that uses no service.
- After each request, the renderer destroys the component and the instance.
- An unknown name throws `IslandNotFoundError`. A name that does not match `ISLAND_NAME` stops
  `createIslandRenderer`.
- The renderer uses `renderComponent` of `@ember/renderer`. Node has no global `Element`, and
  `renderComponent` reads it. The renderer gives Node an `Element` for the time of the
  synchronous render only, and then removes it.
- The component gets the props, not the headers. The island renderer does not register
  `veneer:request`.
- Rehydration is not available for islands: `renderComponent` always uses the client builder
  of Glimmer. The browser replaces the server HTML of the island.

The test app `tests/fixtures/blog-app.mjs` has the island `PostCard`. The props
`{ "post": { "title": "Hi & bye", "tags": ["x", "y"] } }` give this body:

```html
<article class="post-card">
  <h2>Hi &amp; bye</h2>
  <ul class="tags">
    <li>x</li>
    <li>y</li>
  </ul>
</article>
```

## The sidecar

```bash
npx veneer-sidecar dist/ssr/ssr.js --port 4300 --host 127.0.0.1
```

- `POST /render` with a `RenderRequest` gives a `RenderResult`.
- `POST /island` with an `IslandRequest` gives an `IslandResult`, when the module exports
  `renderIsland` next to `render`. Without the export, `/island` gives 404.
- `GET /health` gives `ok`.
- A body that is not JSON, or a bad request, gives 400. A body larger than 1 MB gives 413. An
  error in the render gives 500 (`{ "error": "the render failed" }`), and the sidecar logs it.
- An island name that the renderer does not have gives 404 (`{ "error": "no island NAME" }`).

```bash
curl -X POST http://127.0.0.1:4300/island \
  -d '{ "name": "PostCard", "props": { "post": { "title": "Hi", "tags": ["x"] } } }'
# {"status":200,"html":"<div data-veneer-island=\"PostCard\">...</div>"}
```

Listen on a private address only: the sidecar trusts the host. `VENEER_PORT` and `VENEER_HOST`
set the defaults. `createSidecar({ render, renderIsland? })` gives the same server, for a Node
host.

### An error in a route template

Ember renders a route in the run loop, after `instance.visit()` has its result. One run loop
renders the instances of all requests. So an error in a route template does not reject
`visit()`. With no `onerror`, it is an uncaught exception, and the Node process stops.

The renderer catches the error in the renderer of each app instance, and the request that threw
it rejects: the sidecar answers 500 and keeps running. Requests that run at the same time keep
their own errors. The renderer sets an Ember `onerror` that drops these render errors. It gives
each other error to the `onerror` of the app, or throws it, as Ember does with no `onerror`.

This uses two private APIs of ember-source 7.4.2: `setOnerror` in
`@ember/-internals/error-handling`, and `RendererState#renderRoots` in
`dist/dev/packages/shared-chunks/index-CIxO0NXy.js`. On a version without `renderRoots`, a
render error stops the process again. An error in an island render gives 500 on each version,
because `renderComponent` throws at once.

## Ember in Node with no bundle

`node --import @veneer-ts/ssr/register app.js` installs Node module hooks. They resolve the bare
Ember names (`@ember/application`) to the files of `ember-source`, as Embroider does in a build.
The CLI installs them too. Use them in development and in tests. In production, load a Vite SSR
bundle.

## Speed

`pnpm --filter @veneer-ts/ssr bench` renders the blog app of the tests. On Node 24.11.1, with
1,000 requests one after the other: mean 1.87 ms, p50 1.54 ms, p95 4.13 ms, p99 6.09 ms. The
first request (with the boot) is 32 ms. The heap is 16 MB.

## License

MIT. See [LICENSE](https://github.com/joegaudet/veneer/blob/main/LICENSE).
