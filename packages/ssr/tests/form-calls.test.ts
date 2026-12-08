import { describe, expect, it } from 'vitest'
import {
  FORM_COOKIE_DELETE,
  FORM_COOKIE_DELETE_SECURE,
  MAX_FUNCTION_BODY_BYTES,
  readFormCookie,
} from '@veneer-ts/ssr'
import { formCall, formFixture } from './functions/form-host'

// The TS reference of fixtures/form-calls.json. Each host adapter runs the same cases.
describe('the form post cases of form-calls.json', () => {
  it('has the limits and the delete cookie of the contract', () => {
    expect(formFixture.maxBodyBytes).toBe(MAX_FUNCTION_BODY_BYTES)
    expect(formFixture.deleteCookie).toBe(FORM_COOKIE_DELETE)
    expect(formFixture.deleteCookieSecure).toBe(FORM_COOKIE_DELETE_SECURE)
  })

  for (const kind of ['csrf', 'origin'] as const) {
    const cases = formFixture.cases.filter(c => c.hosts === 'all' || c.hosts === kind)
    it.each(cases.map(c => [c.name, c] as const))(`a ${kind} host: %s`, (_name, fixtureCase) => {
      expect(formCall(fixtureCase.request, kind)).toEqual(fixtureCase.response)
    })
  }

  it.each(formFixture.pageCookie.map(c => [c.name, c] as const))(
    'the page reads the cookie: %s',
    (_name, { cookie, form, secure = false }) => {
      expect(readFormCookie(cookie, { secure }) ?? null).toEqual(form)
    },
  )
})
