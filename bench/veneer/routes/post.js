import Route from '@ember/routing/route'
import { getOwner } from '@ember/owner'

// The page of one post. The host sent `{ post: findPost(id) }` as props, as in routes/posts.js.
export default class PostRoute extends Route {
  model() {
    return getOwner(this).lookup('veneer:request').props.post
  }
}
