# Veneer

Veneer is a downstream distribution of Ember. It adds server-side rendering on Rails, Django and
Node, array and object literals in templates, typed query params and context. It is part of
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

| Package                   | Folder                  | What it does                                                                                 |
| ------------------------- | ----------------------- | -------------------------------------------------------------------------------------------- |
| `@veneer-ts/ssr`          | `packages/ssr`          | The render contract, the Ember renderer for Node, the render sidecar (`veneer-sidecar`).     |
| `@veneer-ts/ember`        | `packages/ember`        | `VeneerService`: the props of the host, on the server and in the browser.                    |
| `@veneer-ts/compiler`     | `packages/compiler`     | Array and object literals in templates: a Vite plugin and the `veneer-literals` codemod.     |
| `@veneer-ts/query-params` | `packages/query-params` | Typed query params: codecs, defaults that stay out of the URL, a first list of Ember quirks. |
| `@veneer-ts/ember-source` | `ember-source`          | `ember-source` with `createContext()` (RFC 1200, ember.js #21450), and its build bot.        |
| `@veneer-ts/test-support` | `packages/test-support` | Request builders for tests.                                                                  |
| `veneer-rails` (gem)      | `ruby/veneer-rails`     | `render_veneer(props:)` for a Rails controller.                                              |
| `veneer-django` (PyPI)    | `python/veneer-django`  | `veneer_django.render(request, props)` for a Django view.                                    |

## With or without Veneer

Each Veneer feature is optional. An app on stock Ember keeps its code.

```gjs
{{! Without Veneer }}
<PostList @posts={{@model}} @sort={{ hash key="date" dir="desc" }} @tags={{array "ember" "ssr"}} />

{{! With Veneer: @veneer-ts/compiler writes the line above from this line }}
<PostList @posts={{@model}} @sort={{ { key: "date", dir: "desc" } }} @tags={{["ember", "ssr"]}} />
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
