// The helpers that render Ember in Node. They need ember-source, and the test runner must resolve
// the `@ember/*` names (Vite, or the Node hooks of `@veneer-ts/ssr/register`). The root entry
// (`renderRequest`) does not import Ember.
export {
  renderLive,
  renderToString,
  type LiveRender,
  type RenderToStringOptions,
} from './render.js'
export { ssrTestApp, type RouteMapCallback, type SsrTestAppOptions } from './app.js'
