import Component from '@glimmer/component';
import { TagList, Sorter, Greet } from './parts.gts';

export default class Errors extends Component {
  <template>
    <TagList @tags={{[1, "b"]}} />
    <Sorter @sort={{ {key: "date", dir: "sideways"} }} />
    <Greet @greeting={{hello="Hello"}} />
  </template>
}
