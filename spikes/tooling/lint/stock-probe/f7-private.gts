import Component from '@glimmer/component';
export default class F extends Component {
  #target = 'w';
  <template>
    <p>Hello {{this.#target}}</p>
  </template>
}
