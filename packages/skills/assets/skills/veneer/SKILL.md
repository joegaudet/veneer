---
name: veneer
description: Move an Ember app to Veneer and use it (@veneer-ts/*): veneer adopt and eject, literals and template strings in templates, the veneer service and Head, islands, rehydration, the render sidecar and the host adapters (Express, Fastify, Hono, NestJS, Next.js, Rails, Django, FastAPI, Laravel). Use when an Ember app needs server rendering or islands, or when a template uses Veneer syntax.
---

# Veneer

Veneer is a distribution of Ember. It adds server rendering, islands, rehydration, and array
and object literals and template strings in templates, without a fork.

Veneer is not released. The `@veneer-ts` packages are not on npm yet. Do not use them in
production.

Guide: https://ember-workbench.dev/veneer/

## Adopt and eject

```sh
veneer adopt [path] [--features <list>] [--no-tests] [--dry-run]
veneer eject [path] [--dry-run]
```

- Run `veneer adopt --dry-run` first, and read the diff.
- The default features are `literals,strings,vite,service`. `ember-source` (the Veneer build of
  Ember) is never a default.
- `adopt` writes a test for each file that it changes. Keep these tests. `eject` removes them.
- The command installs no packages. After it, install, build and run the tests of the app.
- The app must build with Vite (Embroider). `adopt` changes templates only when the Vite config
  runs `veneerLiterals()`.

## Template syntax

`@veneer-ts/compiler/vite` (`veneerLiterals()`, the first Vite plugin) changes each form to
stock Glimmer:

| You write                      | Ember gets              |
| ------------------------------ | ----------------------- |
| `[1, 2]` or `[1 2]`            | `(array 1 2)`           |
| `{ a: 1 }` or `(a=1)`          | `(hash a=1)`            |
| `` `Hi ${@name}` ``            | `(concat "Hi " @name)`  |
| `this.#count` (class template) | a private accessor call |

- Put a helper call in an array or an object in parentheses: `[(concat "a" b)]`.
- For an object as the full mustache, put a space after `{{`: `@post={{ { title: "x" } }}`.
- A key is a plain name. No quotes, no computed key, no spread, no key with no value.

## In the app

```ts
import type { VeneerService } from '@veneer-ts/ember'

export default class PostRoute extends Route {
  @service declare veneer: VeneerService

  model({ id }: { id: string }) {
    return this.veneer.take<Post>('post') ?? this.store.findRecord('post', id)
  }
}
```

- `take(key)` gives the prop of the host one time. A later visit fetches.
- `isServer`, `headers` and `setStatus(404)` work in a server render.
- `<Head @title=… @meta=… @link=… @canonical=… />` sets the tags of the document, on the server
  and in the browser.
- Rehydration: render with `createEmberRenderer({ app, rehydrate: true })`, and boot the
  browser app with `visitWithRehydration(app, readState(document)?.url ?? location.pathname)`.

## Islands

An island is one Ember component in a page that the host renders, with its server HTML and its
props. Rails: `<%= veneer_island "PostCard", post: … %>`. Django:
`{% veneer_island "PostCard" props %}`. In the browser bundle:

```ts
import { bootIslands } from '@veneer-ts/ember'

const islands = bootIslands({ islands: { PostCard } })
```

Give `owner` when a component uses services.

## Host adapters and the sidecar

Node hosts: `@veneer-ts/express`, `fastify`, `hono`, `nestjs`, `next`. They render in the
process (`createEmberRenderer`) or send the request to the render sidecar:

```js
import { createSidecarClient } from '@veneer-ts/ssr' // '@veneer-ts/ssr/fetch' for Hono and Next.js
import { createVeneer } from '@veneer-ts/express'

const { render, renderIsland } = createSidecarClient({
  url: env.VENEER_URL,
  token: env.VENEER_TOKEN,
})
const veneer = createVeneer({ render, renderIsland, assets: { scripts: ['/assets/app.js'] } })

app.get('/posts/:id', async (req, res) => {
  await veneer.render(req, res, { post: await loadPost(req.params.id) })
})
```

Other hosts: the `veneer-rails` gem (`render_veneer(props: …)`), `veneer-core` for Rack, the
`veneer-django` and `veneer-fastapi` packages, and `joegaudet/veneer-laravel`
(`Veneer::render($request, […])`).

- Start the sidecar with `npx veneer-sidecar dist/ssr/ssr.js`. On an address that is not
  loopback it needs a token: `--token-file` or `VENEER_SIDECAR_TOKEN`. There is no `--token`
  option.
- Keep the sidecar URL and token in Till (`till.yml`, `kind: secret` for the token), not in a
  committed file. Do not put the token in a log line or an error.

## Tests

`@veneer-ts/test-support` has `renderRequest()`, and `renderToString`, `renderLive` and
`ssrTestApp` in `@veneer-ts/test-support/ember`. Component and acceptance tests use a Harnessed
harness and `@harnessed-ts/should` matchers, not raw `find` or `assert.dom`. In demos, use
Joinery components.
