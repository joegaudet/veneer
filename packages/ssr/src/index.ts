// The root entry of `@veneer-ts/ssr`: each export of `@veneer-ts/ssr/fetch` (the parts that use
// only Web APIs), and the sidecar server for Node. A host for a runtime with no Node API imports
// `@veneer-ts/ssr/fetch`.
export * from './fetch.js'
export {
  createSidecar,
  createSidecarHandler,
  type SidecarHandler,
  type SidecarOptions,
} from './sidecar.js'
export {
  functionsMiddleware,
  nodeFunctionRequest,
  sendFunctionResponse,
  type NodeFunctionMessage,
} from './node-functions.js'
