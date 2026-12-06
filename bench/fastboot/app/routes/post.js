import Route from '@ember/routing/route'
import { service } from '@ember/service'
import { findPost } from 'fastboot-app/data'

// The page of one post: the post, its comments and the related posts, from the in-memory module.
// The shoebox gets the same data, as in routes/posts.js.
export default class PostRoute extends Route {
  @service fastboot

  model({ id }) {
    const post = findPost(id)
    if (this.fastboot.isFastBoot) this.fastboot.shoebox.put('post', post)
    return post
  }
}
