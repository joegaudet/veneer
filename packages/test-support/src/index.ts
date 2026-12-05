import type { RenderRequest } from '@veneer-ts/ssr'

/** A valid render request for a test. The parts that the test gives replace the defaults. */
export function renderRequest(parts: Partial<RenderRequest> = {}): RenderRequest {
  return { url: '/', headers: {}, props: {}, ...parts }
}
