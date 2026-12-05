# @veneer-ts/ember

The Veneer service for an Ember app. It gives a route the props that the host (Rails, Django
or Node) loaded for the page, on the server and in the browser. With no Veneer host, the props
are empty and the app fetches its data, as a stock Ember app does.

> Veneer is not released. Do not use this package in production yet.

```bash
pnpm add @veneer-ts/ember
```

The addon puts the service at `service:veneer`.

```ts
import Route from '@ember/routing/route'
import { service } from '@ember/service'
import type { VeneerService } from '@veneer-ts/ember'

export default class PostRoute extends Route {
  @service declare veneer: VeneerService
  @service declare store: StoreService

  model({ id }: { id: string }) {
    // The props of the host on the first visit. A later visit fetches.
    return this.veneer.take<Post>('post') ?? this.store.findRecord('post', id)
  }
}
```

- `props`: all the props of the page. `{}` with no Veneer host.
- `take(key)`: the prop `key`, one time only. Each later call gives undefined.
- `isServer`: true in a server render.
- `headers`: the request headers of a server render. `{}` in the browser.
- `setStatus(code)`: sets the status of a server render, such as 404. No effect in the browser.
- `readState(document)`: reads the state script (`#veneer-state`) that the host put in the page.

## License

MIT. See [LICENSE](https://github.com/joegaudet/veneer/blob/main/LICENSE).
