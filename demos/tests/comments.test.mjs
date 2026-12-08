import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addComment, MAX_COOKIE, readComments, SEED } from '../server-functions/comments.mjs'

const KEY = 'k'.repeat(64)
/** The Cookie header that a browser sends back for a Set-Cookie value. */
const back = setCookie => setCookie.split(';')[0]

test('with no cookie, the post has the seed comments', async () => {
  assert.deepEqual(await readComments(undefined, KEY), SEED)
  assert.deepEqual(await readComments('other=1', KEY), SEED)
})

test('a new comment gets the next id, and the cookie gives it back', async () => {
  const { comment, cookie } = await addComment(SEED, 'Hello', KEY, { secure: false })
  assert.deepEqual(comment, { id: 3, body: 'Hello' })
  assert.match(cookie, /HttpOnly/)
  assert.match(cookie, /SameSite=Lax/)
  assert.doesNotMatch(cookie, /Secure/)
  assert.deepEqual(await readComments(back(cookie), KEY), [...SEED, comment])
  assert.match((await addComment(SEED, 'x', KEY, { secure: true })).cookie, /Secure/)
})

test('a changed cookie, or a cookie of a different key, gives the seed comments', async () => {
  const { cookie } = await addComment(SEED, 'Hello', KEY, { secure: false })
  assert.deepEqual(await readComments(back(cookie), 'z'.repeat(64)), SEED)
  const forged = back(cookie).replace(/Hello/, 'Hi')
  assert.deepEqual(await readComments(forged, KEY), SEED)
})

test('the cookie stays small: the oldest added comments go first', async () => {
  let comments = SEED
  let cookie
  for (let n = 0; n < 5; n++) {
    ;({ cookie } = await addComment(comments, 'x'.repeat(2000), KEY, { secure: false }))
    comments = await readComments(back(cookie), KEY)
  }
  assert.ok(cookie.length <= MAX_COOKIE, `${cookie.length} bytes`)
  assert.deepEqual(comments.slice(0, 2), SEED)
  assert.equal(comments.at(-1).id, 7)
  assert.ok(comments.length >= 3)
})
