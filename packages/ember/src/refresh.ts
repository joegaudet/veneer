// The link between the server function client and `VeneerService`. The client has no owner, so
// the service of the app in the browser registers its `refresh()` here when it is made. This
// module imports nothing from Ember.

type Refresher = () => Promise<void>

let refresher: Refresher | undefined

/**
 * Registers the refresh of the page. It gives the function that removes it, but only while it
 * is still the registered refresh. `VeneerService` calls it in the browser only: a server
 * render must never register, because a sidecar shares this module between requests.
 */
export function setPageRefresher(refresh: Refresher): () => void {
  refresher = refresh
  return () => {
    if (refresher === refresh) refresher = undefined
  }
}

/**
 * Loads the data of the page again, after a server function asked for it. It never rejects, so
 * the call keeps its value:
 *
 * - With a `VeneerService` in the browser, it runs `refresh()` of the service. When that
 *   fails, the error goes to `console.error`.
 * - With no service (an island page, or a page with no Ember app), it reloads the page: this is
 *   the only refresh that gives the page the new data of the host.
 */
export async function refreshPage(): Promise<void> {
  try {
    if (refresher) await refresher()
    else globalThis.location?.reload()
  } catch (error) {
    console.error('veneer: the refresh of the page failed.', error)
  }
}

/**
 * Makes the `VeneerService` of an app instance, so it registers its refresh at boot. The
 * instance initializer of the app tree (`app/instance-initializers/veneer.js`) calls it: without
 * it, an app whose routes never look up the service reloads the page on a refresh.
 */
export function bootVeneerService(instance: { lookup(name: string): unknown }): void {
  instance.lookup('service:veneer')
}
