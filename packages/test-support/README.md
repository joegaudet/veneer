# @veneer-ts/test-support

Test helpers for [Veneer](https://joegaudet.com/veneer/).

```ts
import { renderRequest } from '@veneer-ts/test-support'

const request = renderRequest({ url: '/posts/1', props: { post } })
```

- `renderRequest(parts?)`: a valid render request. The parts that the test gives replace the
  defaults (`url: '/'`, no headers, no props).

The Harnessed harnesses of the Veneer components come here, when Veneer has components.

## License

MIT. See [LICENSE](https://github.com/joegaudet/veneer/blob/main/LICENSE).
