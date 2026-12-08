// The four functions of the JS manifest of fixtures/function-forward.json: the functions that a
// Ruby, Python or PHP host sends to the sidecar. The sidecar tests, the CLI test and the test of
// `veneer manifest --runtime js` import this module. Node loads it with no build step (type
// stripping), so it uses only erasable TypeScript.
import { z } from 'zod'
import { serverFunction } from '@veneer-ts/ssr'

const none = z.object({})

/** Returns its args and the user of its context (null when the context has no user). */
export const echoJs = serverFunction({
  args: z.object({ text: z.string().min(1), postId: z.number().int().optional() }),
  result: z.object({
    text: z.string(),
    postId: z.number().int().optional(),
    user: z.string().nullable(),
  }),
  run: (args, { context }: { context: { user?: unknown } }) => ({
    ...args,
    user: typeof context.user === 'string' ? context.user : null,
  }),
})

export const failJs = serverFunction({
  args: none,
  result: z.null(),
  run: () => {
    throw new Error('secret: the sidecar password is hunter2')
  },
})

export const refreshJs = serverFunction({
  args: none,
  result: z.null(),
  run: (_args, { refresh }) => {
    refresh()
    return null
  },
})

/** Ends after 1 second: longer than the time limit of the sidecar tests. */
export const slowJs = serverFunction({
  args: none,
  result: z.null(),
  run: () => new Promise<null>(done => setTimeout(() => done(null), 1000)),
})
