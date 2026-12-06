// The routes of the benchmark blog. The router of each variant calls `Router.map(map)`:
// ember-source 7.4.2, dist/prod/packages/@ember/routing/router.js (`static map`), and
// dist/prod/packages/@ember/routing/lib/dsl.js (`route(name, options)`).
export function map() {
  this.route('about')
  this.route('posts')
  this.route('post', { path: '/posts/:id' })
}
