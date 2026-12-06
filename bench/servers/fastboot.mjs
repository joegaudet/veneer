// The FastBoot variant: `node servers/fastboot.mjs`.
//
// For each request: `fastboot.visit(url, { request, response })` builds an app instance in the
// sandbox, boots it, visits the URL (the model hook reads the in-memory data and puts it in the
// shoebox), serializes the SimpleDOM document, and `result.html()` puts the body and the
// shoebox into dist/index.html. The server then sends the status, the headers and the HTML.
//
// The API: the README of fastboot 6.0.0 ("Usage", "Result"). `visit()` rejects on a render
// error, because `resilient` is false (src/index.js). The status and the headers: as
// fastboot-express-middleware 5.0.2 (src/index.js) sends them, with no Express and no log line.
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import FastBoot from 'fastboot'
import { fail, listen } from './common.mjs'

const fastboot = new FastBoot({
  distPath: fileURLToPath(new URL('../fastboot/dist', import.meta.url)),
})

const server = createServer(async (request, response) => {
  try {
    const result = await fastboot.visit(request.url, { request, response })
    const html = await result.html()
    for (const [name, value] of result.headers.entries()) response.setHeader(name, value)
    response.writeHead(result.statusCode, { 'content-type': 'text/html; charset=utf-8' })
    response.end(html)
  } catch (error) {
    fail(response, error)
  }
})
listen(server, 'fastboot')
