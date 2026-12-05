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

## The sidecar

```bash
npx veneer-sidecar dist/ssr/ssr.js --port 4300 --host 127.0.0.1
```

- `POST /render` with a `RenderRequest` gives a `RenderResult`.
- `GET /health` gives `ok`.
- A body that is not JSON, or a bad request, gives 400. A body larger than 1 MB gives 413. An
  error in the render gives 500, and the sidecar logs it.

Listen on a private address only: the sidecar trusts the host. `VENEER_PORT` and `VENEER_HOST`
set the defaults. `createSidecar({ render })` gives the same server, for a Node host.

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
