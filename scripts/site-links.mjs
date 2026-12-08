#!/usr/bin/env node
// Checks that each local link of docs/site/index.html resolves to a file in docs/site. Run it
// after `pnpm site:build`, which copies the knowledge base into docs/site/docs.
//
//   pnpm site:check          pages.yml runs it before the upload
//   pnpm site:serve          serves docs/site at http://127.0.0.1:4173/veneer/
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))

/** The values of an attribute, without code blocks, whose text can look like markup. */
export const attributes = (text, name) =>
  [
    ...text.replace(/<pre>[\s\S]*?<\/pre>/g, '').matchAll(new RegExp(`\\s${name}="([^"]*)"`, 'g')),
  ].map(match => match[1])

/** The links and sources of a page that stay on the site. */
export const localLinks = html =>
  [...attributes(html, 'href'), ...attributes(html, 'src')].filter(
    url => !/^(https?:|#|mailto:|data:)/.test(url) && url !== './',
  )

/**
 * The pages that the check reads: the landing page, and the index and each page of the demos and
 * of the guide.
 */
function pages(site) {
  const found = ['index.html']
  for (const part of ['demos', 'guide']) {
    const folder = join(site, part)
    if (!existsSync(folder)) continue
    if (existsSync(join(folder, 'index.html'))) found.push(`${part}/index.html`)
    for (const entry of readdirSync(folder, { withFileTypes: true }))
      if (entry.isDirectory() && existsSync(join(folder, entry.name, 'index.html')))
        found.push(`${part}/${entry.name}/index.html`)
  }
  return found
}

/**
 * The problems of the local links of each page of `site`, as messages. A link resolves from the
 * folder of its page. A problem of a page other than index.html names the page first.
 */
export function checkSite(site) {
  const problems = []
  for (const page of pages(site)) {
    const folder = dirname(page)
    for (const url of new Set(localLinks(readFileSync(join(site, page), 'utf8')))) {
      const path = url.split('#')[0]
      const file = join(folder, path.endsWith('/') ? `${path}index.html` : path)
      if (!existsSync(join(site, file)))
        problems.push(
          `${page === 'index.html' ? '' : `${page}: `}${url}: docs/site/${file} is missing`,
        )
    }
  }
  return problems
}

const TYPES = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain',
}

/** Serves `dir` at /veneer/, as Pages does. */
export function serve(dir, { port = 0 } = {}) {
  const base = '/veneer/'
  const server = createServer((request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname))
    if (path === '/veneer') {
      response.writeHead(301, { location: base })
      return response.end()
    }
    const from = resolve(dir)
    let file = join(from, path.slice(base.length))
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
    if (!path.startsWith(base) || !file.startsWith(from) || !existsSync(file)) {
      response.statusCode = 404
      return response.end()
    }
    response.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream')
    response.end(readFileSync(file))
  })
  return new Promise(done =>
    server.listen(port, '127.0.0.1', () =>
      done({ server, url: `http://127.0.0.1:${server.address().port}/` }),
    ),
  )
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const site = join(repoRoot, 'docs', 'site')
  if (process.argv.includes('--serve')) {
    const { url } = await serve(site, { port: 4173 })
    console.log(`${url}veneer/`)
  } else {
    const problems = checkSite(site)
    for (const problem of problems) console.error(`site-links: ${problem}`)
    if (problems.length > 0) process.exitCode = 1
    else console.log('site-links: each local link resolves')
  }
}
