import Component from '@glimmer/component'

// The author of a post or a comment, with the initials of the name.
export default class AuthorBadge extends Component {
  get initials() {
    return this.args.author.name
      .split(' ')
      .map(part => part[0])
      .join('')
  }

  <template>
    <span class="author">
      <span class="avatar" aria-hidden="true">{{this.initials}}</span>
      <span class="name">{{@author.name}}</span>
      <span class="handle">@{{@author.handle}}</span>
    </span>
  </template>
}
