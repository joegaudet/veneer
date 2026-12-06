// The Node host of the two Veneer variants. It is the core of each Node adapter of Veneer
// (`createVeneerHost` of @veneer-ts/ssr; @veneer-ts/express does the same in an Express route),
// on a plain `node:http` server.
//
// For each request, the host loads the props of the page (props.mjs), and `host.page()` gives
// the props to the renderer, and the renderer result to `pageHtml()`. The document has the
// state script with the props, as the FastBoot document has the shoebox.
import { createServer } from 'node:http'
import { createVeneerHost } from '@veneer-ts/ssr'
import { fail, listen } from './common.mjs'
import { propsFor } from './props.mjs'

/** Serves the pages with `render`: the Ember renderer, or the render of the sidecar client. */
export function serve(render, name) {
  const host = createVeneerHost({
    render,
    assets: { styles: ['/assets/vendor.css', '/assets/app.css'], scripts: ['/assets/app.js'] },
    // The benchmark must not measure the page for the browser only: an error is a 500.
    fallback: false,
  })
  const server = createServer(async (request, response) => {
    try {
      const answer = await host.page({
        url: request.url,
        headers: request.headers,
        props: propsFor(request.url),
      })
      if (answer.redirect) {
        response.writeHead(answer.status, { ...answer.headers, location: answer.location })
        response.end()
      } else {
        response.writeHead(answer.status, answer.headers)
        response.end(answer.html)
      }
    } catch (error) {
      fail(response, error)
    }
  })
  listen(server, name)
}
