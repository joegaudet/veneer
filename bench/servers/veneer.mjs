// The Veneer variant in the process: `node servers/veneer.mjs`. The host and the Ember renderer
// (`createEmberRenderer` of @veneer-ts/ssr/ember, in the SSR bundle veneer/dist/ssr.js) are in
// one process.
//
// For each request: the host loads the props, copies them as JSON, and calls the renderer. The
// renderer builds an app instance, boots it, visits the URL (the model hook reads the props) and
// serializes the SimpleDOM document. `pageHtml()` puts the head, the body and the state script
// into the document.
import { render } from '../veneer/dist/ssr.js'
import { serve } from './veneer-host.mjs'

serve(render, 'veneer')
