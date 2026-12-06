// The parts that the three benchmark servers share. Each server is a plain `node:http` server
// with no framework, so the HTTP layer is the same in each variant.

/**
 * Listens on 127.0.0.1 at the port of `PORT` (0 gives a free port), and writes one line when
 * the server is ready. The harness waits for this line. The sidecar CLI writes the same form.
 */
export function listen(server, name) {
  server.listen(Number(process.env.PORT ?? 0), '127.0.0.1', () => {
    console.log(`${name}: listening on http://127.0.0.1:${server.address().port}`)
  })
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.on(signal, () => {
      server.closeAllConnections()
      server.close(() => process.exit(0))
    })
}

/** Answers 500 with the message of the error. The harness counts each answer that is not 200. */
export function fail(response, error) {
  console.error(error)
  if (!response.headersSent) response.writeHead(500, { 'content-type': 'text/plain' })
  response.end(String(error?.message ?? error))
}
