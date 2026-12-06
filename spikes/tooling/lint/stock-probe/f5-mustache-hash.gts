import Component from '@glimmer/component';
export default class F extends Component {
  #target = 'w';
  <template>
    <Greet @greeting={{hello="Hello" target="world"}} />
  </template>
}
