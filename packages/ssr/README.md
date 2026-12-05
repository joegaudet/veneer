# @veneer-ts/ssr

The render contract of [Veneer](https://joegaudet.com/veneer/). The host (Rails, Django or Node)
sends a render request to the renderer. The renderer answers with the rendered page.

> Veneer is in planning. This package has the contract and the trust boundary only. The Vite
> SSR runner and the render sidecar come next.

```ts
import { parseRenderRequest, type Render } from '@veneer-ts/ssr'

const render: Render = async request => ({
  status: 200,
  head: '<title>Posts</title>',
  body: '<main>…</main>',
  state: {},
})

// The sidecar reads each request through the trust boundary.
const page = await render(parseRenderRequest(JSON.parse(body)))
```

- `RenderRequest`: `{ url, headers, props }`. `url` is a path on the site. Each header name is
  in lower case. `props` is the data that the host loaded for the page.
- `RenderResult`: `{ status, head, body, state }`.
- `parseRenderRequest(value)` returns a `RenderRequest`, or throws a `RenderRequestError` that
  names the bad field.

## License

MIT. See [LICENSE](https://github.com/joegaudet/veneer/blob/main/LICENSE).
