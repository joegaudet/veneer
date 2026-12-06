// The code of step 4. The build compiles it with tsc, next to the route types that veneer-routes
// writes from router.mjs, and the demo shows the real error.
export const WRONG_ROUTE = `import type RouterService from '@ember/routing/router-service'
import { typedRouter } from '@veneer-ts/router'
import type { RouteModels } from './veneer-routes'

declare const router: RouterService
declare const post: { id: string }
const routes = typedRouter<RouteModels>(router)

routes.urlFor('archive', 2026, 12) // correct
routes.transitionTo('post.coment', post) // a wrong route name
`
