import Route from '@ember/routing/route'
import { getOwner } from '@ember/owner'

// The list page. The host loaded the data (listPosts of ../../shared/data.js) and sent it as
// props. The renderer registers the request at `veneer:request` (README of @veneer-ts/ssr, "The
// Ember renderer"). `getOwner`: ember-source 7.4.2, dist/prod/packages/@ember/owner/index.js.
export default class PostsRoute extends Route {
  model() {
    return getOwner(this).lookup('veneer:request').props.posts
  }
}
