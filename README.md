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

| Package                   | Status    | What it does                                                    |
| ------------------------- | --------- | --------------------------------------------------------------- |
| `@veneer-ts/ssr`          | Skeleton  | The render contract and the request parser. Later, the runner.  |
| `@veneer-ts/test-support` | Skeleton  | Request builders for tests.                                     |
| `@veneer-ts/compiler`     | Planned   | Array and object literals in templates.                         |
| `@veneer-ts/query-params` | Planned   | Typed query params for each route.                              |
| `@veneer-ts/ember-source` | Planned   | `ember-source` with the context patch (RFC 1200).               |
| `veneer-rails` (gem)      | Planned   | The Rails helper that calls the render sidecar.                 |
| `veneer-django` (PyPI)    | Planned   | The Django helper that calls the render sidecar.                |

## Status

Veneer is in planning. The packages have no release yet.

- The one-pager: [docs/one-pagers/2026-12-05-veneer/index.html](docs/one-pagers/2026-12-05-veneer/index.html)
- The knowledge base: [docs/index.html](docs/index.html)

## License

MIT. See [LICENSE](LICENSE).
