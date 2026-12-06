import Component from '@glimmer/component';

export default class BadLiteral extends Component {
  #ok = 1;
  <template>
    {{[1, 2]}}
    {{this.#nope}}
  </template>
}
