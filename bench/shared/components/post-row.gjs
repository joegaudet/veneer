import Component from '@glimmer/component'
import PostMeta from './post-meta'
import TagList from './tag-list'

// One row of the list page: the title, the meta line, a short excerpt and the tags.
export default class PostRow extends Component {
  get excerpt() {
    const { excerpt } = this.args.post
    return excerpt.length > 120 ? `${excerpt.slice(0, 117)}...` : excerpt
  }

  <template>
    <article class="post-row">
      <h2><a href="/posts/{{@post.id}}">{{@post.title}}</a></h2>
      <PostMeta @post={{@post}} />
      <p class="excerpt">{{this.excerpt}}</p>
      <TagList @tags={{@post.tags}} />
    </article>
  </template>
}
