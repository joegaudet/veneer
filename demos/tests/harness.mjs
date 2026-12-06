// The setup of the end-to-end tests of the demos: the site and the build of the demos on two local
// origins, and Chromium. `useDemo(name)` gives the tests of one demo its explainer page.
import { createRequire } from 'node:module'
import { after, before } from 'node:test'
import { fileURLToPath } from 'node:url'
import { serve as serveSite } from '../../scripts/site-links.mjs'
import { serveDemos } from '../serve.mjs'

const require = createRequire(import.meta.url)
const site = fileURLToPath(new URL('../../docs/site', import.meta.url))

/** Starts the servers and the browser before the tests of the file, and stops them after. */
export function useDemo(name) {
  const demo = {}
  let siteServer, browser
  before(async () => {
    const served = await serveSite(site)
    siteServer = served.server
    demo.siteOrigin = new URL(served.url).origin
    demo.demos = await serveDemos({ parentOrigin: demo.siteOrigin })
    // The test fulfills the explainer from a route, so Chromium does not know that it came from a
    // local address, and its Local Network Access check then blocks the frame on 127.0.0.1. On
    // the site, both pages are public, so the check does not apply there.
    browser = await require('playwright').chromium.launch({
      args: ['--disable-features=LocalNetworkAccessChecks'],
    })
    // The tests do not use the internet: a request to another host (the web fonts of the site)
    // gets an empty answer. A slow font server in CI held the load event of the first page.
    demo.browser = await browser.newContext()
    await demo.browser.route(
      url => url.hostname !== '127.0.0.1',
      route => route.fulfill({ status: 200, body: '' }),
    )
    demo.explainer = `${served.url}veneer/demos/${name}/`
  })
  after(async () => {
    await demo.browser?.close()
    await browser?.close()
    await demo.demos?.close()
    siteServer?.close()
  })

  /** Opens the explainer with its frame on the local demos, and collects the errors of the pages. */
  demo.open = async () => {
    const page = await demo.browser.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => message.type() === 'error' && errors.push(message.text()))
    await page.route(demo.explainer, async route => {
      const response = await route.fetch()
      const html = (await response.text()).replace(
        /data-demo-origin="[^"]*"/,
        `data-demo-origin="${demo.demos.origin}"`,
      )
      await route.fulfill({ response, body: html })
    })
    await page.goto(demo.explainer)
    return { page, errors }
  }
  return demo
}

export const frameOf = page => page.frameLocator('iframe.demo-frame')

/** Clicks a step of the explainer, and waits until the demo says that it shows it. */
export async function step(page, n) {
  await page.click(`.demo-steps [data-step="${n}"]`)
  await page.locator(`.demo-steps [data-step="${n}"][aria-current="step"]`).waitFor()
}
