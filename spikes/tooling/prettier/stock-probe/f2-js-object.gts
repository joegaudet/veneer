import Component from '@glimmer/component';
export default class F extends Component {
  #target = 'w';
  <template>
    <Sorter @sort={{ {key: "date", dir: "desc"} }} />
  </template>
}
