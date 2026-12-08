// The server functions of the demo, with Zod, as the guide declares `createComment` for each Node
// host. The Hono host serves them (`createVeneer({ functions })`), and the build runs
// `veneer manifest` on this module, then `veneer functions` on the manifest, for the Ember app.
import { z } from 'zod'
import { serverFunction } from '@veneer-ts/ssr'

export const createComment = serverFunction({
  args: z.object({
    postId: z.number().int().min(1),
    body: z.string().min(1).max(2000),
  }),
  result: z.object({ id: z.number().int(), body: z.string() }),
  // `context` is the comment store of the request (host/app.mjs): the demo has no database.
  async run({ body }, { context, refresh }) {
    const comment = await context.add(body)
    refresh()
    return comment
  },
})
