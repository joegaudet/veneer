// The data loading of the Veneer host: the host loads the data of the page and sends it to the
// renderer as props. It reads the same in-memory module as the model hooks of the FastBoot app.
import { findPost, listPosts } from '../shared/data.js'

/** The props of the page at `url`. */
export function propsFor(url) {
  const path = url.split('?')[0]
  if (path === '/posts') return { posts: listPosts() }
  const match = /^\/posts\/([^/]+)$/.exec(path)
  if (match) {
    const post = findPost(match[1])
    return post ? { post } : {}
  }
  return {}
}
