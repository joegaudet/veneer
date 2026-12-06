import Component from '@glimmer/component';
export default class F extends Component {
  #target = 'w';
  <template>
    <People @people={{["Tom" "Katie" @person]}} />
  </template>
}
