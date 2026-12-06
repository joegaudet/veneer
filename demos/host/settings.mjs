/**
 * The sidecar of the host: by default the sidecar of this deployment, so a preview calls its
 * own sidecar and not the one of production. Deployment Protection guards a deployment URL, so
 * each call sends the bypass secret of the project (VERCEL_AUTOMATION_BYPASS_SECRET,
 * https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection).
 */
export function sidecarSettings(env, fetch = globalThis.fetch) {
  const sidecarUrl = env['VENEER_SIDECAR_URL'] ?? `https://${env['VERCEL_URL']}/api`
  const secret = env['VERCEL_AUTOMATION_BYPASS_SECRET']
  if (!secret) return { sidecarUrl, fetch }
  return {
    sidecarUrl,
    fetch: (url, init = {}) => {
      const headers = new Headers(init.headers)
      headers.set('x-vercel-protection-bypass', secret)
      return fetch(url, { ...init, headers })
    },
  }
}
