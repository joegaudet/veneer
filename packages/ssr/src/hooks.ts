// Node module hooks: resolve the bare Ember names (`@ember/application`) to ember-source, as a
// bundler does. `@veneer-ts/ssr/register` installs them. Use them to run an Ember app in Node
// with no bundle, in development and in tests. A production sidecar loads a Vite SSR bundle.
import { emberSourceCandidates } from './ember-names.js'

interface ResolveContext {
  conditions: string[]
  importAttributes: Record<string, string>
  parentURL?: string
}

interface ResolveResult {
  url: string
  format?: string | null
  shortCircuit?: boolean
}

type NextResolve = (specifier: string, context?: ResolveContext) => Promise<ResolveResult>

/** The data that `register` sends: the URL that finds ember-source when the importer cannot. */
export interface HookData {
  base: string
}

let base: string | undefined

export function initialize(data: HookData | undefined): void {
  base = data?.base
}

export async function resolve(
  specifier: string,
  context: ResolveContext,
  next: NextResolve,
): Promise<ResolveResult> {
  const candidates = emberSourceCandidates(specifier)
  if (candidates.length === 0) return next(specifier, context)
  // First from the importer. Then from the base: with a strict layout (pnpm), a package such as
  // @glimmer/component imports `@ember/component` but cannot find ember-source itself.
  const parents = [context.parentURL, base].filter((url): url is string => url !== undefined)
  for (const parentURL of parents) {
    for (const candidate of candidates) {
      try {
        return await next(candidate, { ...context, parentURL })
      } catch {
        // try the next candidate
      }
    }
  }
  return next(specifier, context)
}
