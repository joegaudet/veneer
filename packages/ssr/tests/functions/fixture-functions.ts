// The six functions of fixtures/function-manifest.json, as a Node host declares them: with
// `serverFunction` and Zod (a Standard Schema library). The adapter tests, the handler tests and
// the test of `veneer manifest` import this module. Node can load it with no build step (type
// stripping), so it uses only erasable TypeScript.
import { z } from 'zod'
import { serverFunction } from '@veneer-ts/ssr'

const author = z.object({ name: z.string(), userId: z.number().int().optional() })
const echoArgs = z.object({
  text: z.string(),
  tags: z.array(z.string().min(1)).max(3),
  flag: z.boolean(),
  ratio: z.number(),
  color: z.enum(['red', 'green', 'blue']),
  count: z.number().int().min(0).max(10).optional(),
  note: z.string().max(20).nullable().optional(),
  author,
})
const none = z.object({})

export const badResult = serverFunction({
  args: none,
  result: z.number().int(),
  // The value does not match the result schema: the host answers 500.
  run: () => 'three' as unknown as number,
})

export const createComment = serverFunction({
  args: z.object({ postId: z.number().int().min(1), body: z.string().min(1).max(2000) }),
  result: z.object({ id: z.number().int(), body: z.string() }),
  run: ({ body }, { refresh }) => {
    refresh()
    return { id: 3, body }
  },
})

export const echo = serverFunction({ args: echoArgs, result: echoArgs, run: args => args })

export const fail = serverFunction({
  args: none,
  result: z.null(),
  run: () => {
    throw new Error('secret: the password is hunter2')
  },
})

export const leak = serverFunction({
  args: none,
  result: z.object({ id: z.number().int() }),
  // The key passwordDigest is not in the result schema: the host does not send it.
  run: () => ({ id: 1, passwordDigest: 'secret' }),
})

export const nothing = serverFunction({ args: none, result: z.null(), run: async () => null })

/** Not a server function: the manifest and the hosts ignore it. */
export const helper = (): string => 'not a server function'
