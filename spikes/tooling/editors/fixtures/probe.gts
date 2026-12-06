export default class Demo extends Component {
  #target = 1;
  get x() { return this.#target; }
  <template>
    {{@name}} <p class={{@cls}}>{{this.#target}}</p>
  </template>
}
