// The token of the sidecar. This module uses Node built-ins: only the sidecar and its CLI
// import it, not `@veneer-ts/ssr/fetch`.
import { createHash, timingSafeEqual } from 'node:crypto'
import { BlockList, isIP } from 'node:net'

/** The env var of the token of the `veneer-sidecar` CLI. */
export const TOKEN_ENV = 'VENEER_SIDECAR_TOKEN'

/** The fewest characters of a token. 32 random hex characters are 128 bits. */
export const MIN_TOKEN_LENGTH = 32

/**
 * Throws a `TypeError` for a token that is too short, or that has a character that is not
 * visible ASCII (a space, a line break, a character that is not ASCII). Such a token cannot go
 * in an HTTP header as it is. The message does not show the token.
 */
export function checkToken(token: string): void {
  if (!/^[\x21-\x7e]*$/.test(token))
    throw new TypeError('the token must have visible ASCII characters only, with no space')
  if (token.length < MIN_TOKEN_LENGTH)
    throw new TypeError(`the token must have ${MIN_TOKEN_LENGTH} or more characters`)
}

const digest = (value: string): Buffer => createHash('sha256').update(value, 'utf8').digest()

/**
 * A function that is true when an `Authorization` header has the token: `Bearer TOKEN`, with the
 * scheme in each letter case. It compares the SHA-256 digests of the two tokens with
 * `timingSafeEqual`: the two digests always have the same length, so the time of the compare
 * does not tell the length or the characters of the token.
 */
export function tokenCheck(token: string): (authorization: string | undefined) => boolean {
  const expected = digest(token)
  return authorization => {
    const given = /^bearer +(\S+) *$/i.exec(authorization ?? '')?.[1] ?? ''
    return timingSafeEqual(digest(given), expected)
  }
}

const loopback = new BlockList()
loopback.addSubnet('127.0.0.0', 8, 'ipv4')
loopback.addAddress('::1', 'ipv6')

/**
 * True for a loopback host: an address of 127.0.0.0/8, `::1` (also as an IPv4-mapped address
 * such as `::ffff:127.0.0.1`) and the name `localhost`. Each other address and host name can get
 * requests from a different computer.
 */
export function isLoopbackHost(host: string): boolean {
  if (host.toLowerCase() === 'localhost') return true
  const version = isIP(host)
  return version !== 0 && loopback.check(host, version === 6 ? 'ipv6' : 'ipv4')
}
