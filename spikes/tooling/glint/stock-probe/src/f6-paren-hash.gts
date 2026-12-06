import Component from '@glimmer/component';
import { TagList, Sorter, Badge, Greet, People } from './parts.gts';
export default class F extends Component<{ Args: { count: number; person: string } }> {
  #target = 'world';
  <template>
    <Greet @greeting={{if true (hello="Good night" target="sky")}} />
  </template>
}
