// The comments of the post in the server functions demo. The demo has no database, and on Vercel
// two requests can go to two instances of the host function, so the memory of one instance is
// not enough: the call of the function and the props request after it must see the same list.
// So the comments that a reader adds are in a cookie of the reader, signed with the key of the
// host (HMAC-SHA256, `serializeSigned` of hono). The seed comments are in the code.
import { parseSigned, serializeSigned } from 'hono/utils/cookie'

export const COOKIE = 'veneer-demo-comments'

/** The longest Set-Cookie value. A browser keeps a cookie of 4096 bytes or less. */
export const MAX_COOKIE = 3000

export const SEED = Object.freeze([
  Object.freeze({ id: 1, body: 'Nice post.' }),
  Object.freeze({ id: 2, body: 'Does it work on Laravel?' }),
])

const isAdded = value =>
  typeof value === 'object' &&
  value !== null &&
  Number.isSafeInteger(value.id) &&
  value.id > SEED.length &&
  typeof value.body === 'string' &&
  value.body.length >= 1 &&
  value.body.length <= 2000

/**
 * The comments for the Cookie header of a request: the seed comments, then the comments of the
 * cookie. A cookie with a bad signature or a bad shape gives the seed comments only.
 */
export async function readComments(cookie, key) {
  if (!cookie) return [...SEED]
  const value = (await parseSigned(cookie, key, COOKIE))[COOKIE]
  if (!value) return [...SEED]
  try {
    const added = JSON.parse(value)
    if (Array.isArray(added) && added.every(isAdded)) return [...SEED, ...added]
  } catch {
    // Not JSON: the seed comments.
  }
  return [...SEED]
}

/**
 * Adds a comment to the list that `readComments` gave. Gives the new comment and the Set-Cookie
 * value. When the cookie is too long, the oldest comments that a reader added go first.
 */
export async function addComment(comments, body, key, { secure }) {
  const comment = { id: Math.max(...comments.map(item => item.id)) + 1, body }
  let added = [...comments.slice(SEED.length), comment]
  for (;;) {
    const cookie = await serializeSigned(COOKIE, JSON.stringify(added), key, {
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
      secure,
    })
    // shortcut: one comment of 2000 characters that are not ASCII can still be too long, and the
    // browser then drops the cookie. Store the comments in a database if a demo must keep them.
    if (cookie.length <= MAX_COOKIE || added.length === 1) return { comment, cookie }
    added = added.slice(1)
  }
}
