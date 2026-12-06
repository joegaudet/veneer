import Route from '@ember/routing/route'
import { service } from '@ember/service'
import { listPosts } from 'fastboot-app/data'

// The list page. The model hook reads the data from the in-memory module, and puts it in the
// shoebox, so the app in the browser does not load it again. The Veneer host puts the same data
// in the state script. `shoebox.put` and `isFastBoot`: ember-cli-fastboot 6.0.0,
// addon/services/fastboot.js. `service`: ember-source 7.4.2, @ember/service/index.js.
export default class PostsRoute extends Route {
  @service fastboot

  model() {
    const posts = listPosts()
    if (this.fastboot.isFastBoot) this.fastboot.shoebox.put('posts', posts)
    return posts
  }
}
