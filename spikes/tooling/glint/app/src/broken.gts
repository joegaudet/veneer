import Component from '@glimmer/component';
import { TagList } from './parts.gts';

export default class Broken extends Component {
  <template>
    <TagList @tags={{["a", this.missing]}} />
  </template>
}
