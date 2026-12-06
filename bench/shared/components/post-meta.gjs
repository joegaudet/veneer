import Component from '@glimmer/component'
import AuthorBadge from './author-badge'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// The author, the date and the number of comments of a post.
export default class PostMeta extends Component {
  get date() {
    const [year, month, day] = this.args.post.published.split('-')
    return `${MONTHS[Number(month) - 1]} ${Number(day)}, ${year}`
  }

  <template>
    <p class="meta">
      <AuthorBadge @author={{@post.author}} />
      <time datetime={{@post.published}}>{{this.date}}</time>
      <span class="comment-count">{{@post.commentCount}} comments</span>
    </p>
  </template>
}
