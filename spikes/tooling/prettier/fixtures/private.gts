import Component from '@glimmer/component';

export default class Private extends Component {
  #target = 'world';

  <template>
    <p>Hello {{this.#target}}</p>
  </template>
}
