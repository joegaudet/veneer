// The SSR entry of the React variant: renderToString of react-dom/server
// (https://react.dev/reference/react-dom/server/renderToString). It renders the whole page to one
// string, as FastBoot and Veneer do, so the harness measures the same kind of answer. The page
// has the data of the page in a JSON script for hydrateRoot, as Veneer has its state script and
// FastBoot its shoebox.
import { renderToString } from 'react-dom/server'
import { App, route } from './app.jsx'

/** The JSON of the data, with each `<` escaped, so the JSON cannot close the script tag. */
const dataScript = props =>
  `<script type="application/json" id="react-data">${JSON.stringify(props).replace(/</g, '\\u003c')}</script>`

/** The document of the page at `path`, with `props`: `{ status, html }`. */
export function renderPage(path, props) {
  const page = route(path, props)
  if (!page) return { status: 404, html: '<!DOCTYPE html><html><body>Not found</body></html>' }
  const body = renderToString(<App page={page} />)
  return {
    status: 200,
    html:
      '<!DOCTYPE html><html><head><meta charset="utf-8">' +
      '<link rel="stylesheet" href="/assets/app.css"></head><body>' +
      `<div id="root">${body}</div>${dataScript(props)}` +
      '<script type="module" src="/assets/app.js"></script></body></html>',
  }
}

/** True when the production build of React runs: the harness must not measure the dev build. */
export const PRODUCTION = process.env.NODE_ENV === 'production'
