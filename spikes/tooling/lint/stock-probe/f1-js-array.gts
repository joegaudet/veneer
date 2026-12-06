import Component from '@glimmer/component';
export default class F extends Component {
  #target = 'w';
  <template>
    <TagList @tags={{["a", "b"]}} />
  </template>
}
