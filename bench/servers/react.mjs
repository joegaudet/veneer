// The React variant: `node servers/react.mjs`. The host and renderToString of react-dom/server
// (react/dist/ssr.js) are in one process, as in the Veneer variant in the process.
//
// For each request: the host loads the props (props.mjs, the same data as the other variants),
// renders the page to one string, and puts the props in a JSON script for hydrateRoot.
import { createServer } from 'node:http'
import { PRODUCTION, renderPage } from '../react/dist/ssr.js'
import { fail, listen } from './common.mjs'
import { propsFor } from './props.mjs'

// The development build of React is many times slower: the benchmark must not measure it.
if (!PRODUCTION) throw new Error('react/dist/ssr.js is not the production build of React')

const server = createServer((request, response) => {
  try {
    const path = request.url.split('?')[0]
    const { status, html } = renderPage(path, propsFor(request.url))
    response.writeHead(status, { 'content-type': 'text/html; charset=utf-8' })
    response.end(html)
  } catch (error) {
    fail(response, error)
  }
})
listen(server, 'react')
