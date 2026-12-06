// The host of the Veneer sidecar variant: `VENEER_URL=http://127.0.0.1:4300 node
// servers/veneer-sidecar-host.mjs`. The renderer is a separate process, the `veneer-sidecar` CLI
// of @veneer-ts/ssr with the same SSR bundle (veneer/dist/ssr.js). A Rails, Django or Laravel
// host calls the sidecar in the same way.
//
// For each request: the host loads the props, and `createSidecarClient().render` posts the
// render request as JSON to the sidecar (`POST /render`, with keep-alive). The sidecar parses
// it, renders as the in-process variant does, and answers with the result as JSON. The host
// parses the answer and makes the document with `pageHtml()`.
import { createSidecarClient } from '@veneer-ts/ssr'
import { serve } from './veneer-host.mjs'

const { render } = createSidecarClient({ url: process.env.VENEER_URL })
serve(render, 'veneer-sidecar-host')
