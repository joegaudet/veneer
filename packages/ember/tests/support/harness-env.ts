// The Harnessed env of the happy-dom tests: Testing Library on the body of the page, and a
// settled render after each action.
import { configure } from '@harnessed-ts/core'
import { dom, type DomEnv } from '@harnessed-ts/dom'
import '@harnessed-ts/should/register'
import userEvent from '@testing-library/user-event'
import { renderSettled } from '@ember/renderer'
import type { Page } from './dom'
import { VENEER_TEST_IDS } from './harnesses'

configure(VENEER_TEST_IDS)

/** The env for a harness on `page`. Open the page first: user-event reads its document. */
export function harnessEnv(page: Page): DomEnv {
  return dom({
    user: userEvent.setup({ document: page.document }),
    container: page.document.body as HTMLElement,
    afterAction: renderSettled,
  })
}
