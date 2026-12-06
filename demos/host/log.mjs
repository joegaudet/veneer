// The request log of one page of the demos: the request of the browser to the host, and each call
// of the host to the sidecar. The explainer shows it beside the demo. The log has the JSON bodies,
// never the Authorization header, so the token of the sidecar is not in it.
import { AsyncLocalStorage } from 'node:async_hooks'

const store = new AsyncLocalStorage()

/** The longest body in the log. A longer body is cut, with a note of the rest. */
export const MAX_BODY = 4000

export const clip = text =>
  text.length > MAX_BODY
    ? `${text.slice(0, MAX_BODY)}\n… ${text.length - MAX_BODY} more characters`
    : text

const since = start => Math.round((performance.now() - start) * 10) / 10

/** Runs `fn` with an empty log for the request. */
export const withLog = fn => store.run([], fn)

/** The log of the current request. */
export const currentLog = () => store.getStore() ?? []

/** A call of the sidecar client that writes its request and its answer to the log. */
export const logged = (path, call) => async request => {
  const start = performance.now()
  const entry = {
    from: 'host',
    to: 'sidecar',
    method: 'POST',
    path,
    request: clip(JSON.stringify(request, null, 2)),
  }
  try {
    const answer = await call(request)
    const response = clip(JSON.stringify(answer, null, 2))
    currentLog().push({ ...entry, status: 200, ms: since(start), response })
    return answer
  } catch (error) {
    const status = Number.isInteger(error?.status) ? error.status : 503
    currentLog().push({ ...entry, status, ms: since(start), response: String(error?.message) })
    throw error
  }
}

/** The page entry: the request of the browser and the HTML that the host sends back. */
export const pageEntry = ({ method, path, status, start, html }) => ({
  from: 'browser',
  to: 'host',
  method,
  path,
  status,
  ms: since(start),
  response: clip(html),
})

/** The log as a JSON script tag. Each `<` is escaped, so the JSON cannot close the tag. */
export const logScript = log =>
  `<script type="application/json" id="veneer-demo-log">${JSON.stringify(log).replace(/</g, '\\u003c')}</script>`
