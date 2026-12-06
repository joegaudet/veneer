// A module with a `render` export and no `renderIsland` export: the sidecar has no /island.
export const render = async request => ({
  status: 200,
  head: '',
  body: '',
  headers: {},
  state: { url: request.url, props: request.props },
})
