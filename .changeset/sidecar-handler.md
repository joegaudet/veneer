---
'@veneer-ts/ssr': minor
---

Add `createSidecarHandler`: the request handler of the render sidecar, with no server. Use it
where the platform gives the request and the response, such as a Node function on Vercel.
`createSidecar` uses it, and its routes do not change.
