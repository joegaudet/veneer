# Veneer

Veneer is a downstream distribution of Ember. It adds server-side rendering on Rails, Django and
Node, islands, rehydration, array and object literals and template strings in templates, typed
query params, a typed router and context. It is part of
[Ember Workbench](https://ember-workbench.dev/).

Veneer does not fork Ember. It follows each Ember release, and it keeps a small set of patches.
Each patch names the upstream RFC or pull request that will make it unnecessary.

- An app opts in with a package alias and changes no code.
- Each Ember addon works on Veneer.
- A codemod moves an app back to stock Ember.

## How it works

Veneer has three layers. Each feature goes in the cheapest layer that can hold it.

1. **Plugins on stock Ember.** No patches. They use the Vite build, the template compiler
   plugin, the managers, `Application.visit()` and `renderComponent`.
2. **Shims on private APIs.** Each shim is pinned to Ember versions, and CI tests it on each
   release, beta and canary.
3. **A patched `ember-source`.** Only for changes in the rendering engine. A release bot applies
   the patches to each Ember tag and runs the Ember tests.

## Packages

Each package is built and tested. None is released yet.

| Package                   | Folder                  | What it does                                                                                                   |
| ------------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------- |
| `@veneer-ts/ssr`          | `packages/ssr`          | The render contract, the Ember renderers for Node (routes and islands), the render sidecar (`veneer-sidecar`). |
| `@veneer-ts/ember`        | `packages/ember`        | `VeneerService` (the props of the host), `bootIslands`, `<Head>` and `visitWithRehydration`.                   |
| `@veneer-ts/compiler`     | `packages/compiler`     | Array and object literals and template strings in templates: a Vite plugin and the `veneer-literals` CLI.      |
| `@veneer-ts/query-params` | `packages/query-params` | Typed query params: codecs, defaults that stay out of the URL, a first list of Ember quirks.                   |
| `@veneer-ts/router`       | `packages/router`       | The typed router: route types from `Router.map` (`veneer-routes`), and `typedRouter`.                          |
| `@veneer-ts/shims`        | `packages/shims`        | Shims on private Ember APIs, pinned to Ember versions: `withArgs` (an object as named args).                   |
| `@veneer-ts/codemod`      | `packages/codemod`      | `veneer adopt` and `veneer eject`: move an app to Veneer and back, with a test for each changed file.          |
| `@veneer-ts/ember-source` | `ember-source`          | `ember-source` with `createContext()` (RFC 1200, ember.js #21450), and its build bot.                          |
| `@veneer-ts/test-support` | `packages/test-support` | Request builders, and `renderToString` for fast component tests in Node.                                       |
| `veneer-rails` (gem)      | `ruby/veneer-rails`     | `render_veneer(props:)` for a Rails controller, and `veneer_island` for a view.                                |
| `veneer-django` (PyPI)    | `python/veneer-django`  | `veneer_django.render(request, props)` for a Django view, and `{% veneer_island %}`.                           |

## With or without Veneer

Each Veneer feature is optional. An app on stock Ember keeps its code.

```gjs
{{! Without Veneer }}
<PostList @posts={{@model}} @sort={{ hash key="date" dir="desc" }} @tags={{array "ember" "ssr"}} />

{{! With Veneer: @veneer-ts/compiler writes the line above from this line }}
<PostList @posts={{@model}} @sort={{ { key: "date", dir: "desc" } }} @tags={{["ember", "ssr"]}} />

{{! Without Veneer }}
<Badge @label={{concat @count " new items"}} />

{{! With Veneer: a template string }}
<Badge @label={{`${@count} new items`}} />
```

```erb
<%# Without Veneer: an empty element, and the browser renders the component. %>
<div id="post-card"></div>

<%# With Veneer: the sidecar renders the component in the Rails page, and bootIslands makes it live. %>
<%= veneer_island "PostCard", post: @post.as_json(only: %i[title tags]) %>
```

```ruby
class PostsController < ApplicationController
  include Veneer::Rendering

  # Without Veneer: Rails sends the HTML shell, and the Ember app fetches the post.
  # def show = render "ember/shell"

  # With Veneer: Rails sends the post as props, and the sidecar renders the page.
  def show
    render_veneer(props: { post: Post.find(params[:id]).as_json(only: %i[id title body]) })
  end
end
```

`veneer adopt` (the CLI of `@veneer-ts/codemod`) makes the template and build changes in an app,
and writes a test for each file that it changes. `veneer eject` moves the app back to stock Ember.

## Speed

The Ember renderer of `@veneer-ts/ssr` renders a small routed app in Node, with no FastBoot and
no bundle, at a mean of 1.87 ms for each request (p95 4.13 ms, 1,000 requests on Node 24.11.1).
The heap is 16 MB. See `pnpm --filter @veneer-ts/ssr bench`.

## Status

Veneer is not released. The packages are built and tested, and no version is on npm, RubyGems
or PyPI yet.

- The one-pager: [docs/one-pagers/2026-12-05-veneer/index.html](docs/one-pagers/2026-12-05-veneer/index.html)
- The knowledge base: [docs/index.html](docs/index.html)

## License

MIT. See [LICENSE](LICENSE).
