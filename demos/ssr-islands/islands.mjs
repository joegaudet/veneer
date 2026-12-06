// The island of the SSR demo: a Like button. On the server it renders as HTML only. In the browser,
// `bootIslands` (step 3) or the rehydrated app (step 4) makes it live.
import Component from '@glimmer/component'
import { on } from '@ember/modifier'
import { trackedObject } from '@ember/reactive/collections'
import { template } from '@ember/template-compiler/runtime'

export class PostLikes extends Component {
  static {
    template(
      '<button type="button" class="like" {{on "click" this.like}}>Like ({{this.state.likes}})</button>',
      { component: this, scope: () => ({ on }) },
    )
  }
  state = trackedObject({ likes: this.args.likes ?? 0 })
  like = () => {
    this.state.likes += 1
  }
}
