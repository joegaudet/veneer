import Component from '@glimmer/component';
export default class F extends Component {
  #target = 'w';
  <template>
    {{greet (greeting="Good night" target="sky")}}
  </template>
}
