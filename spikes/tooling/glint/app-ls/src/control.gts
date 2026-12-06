import Component from '@glimmer/component';
import { TagList, Sorter, Badge, Greet, People } from './parts.gts';
import { concat } from '@ember/helper';

export default class Control extends Component<{ Args: { count: number; person: string } }> {
  #target = 'world';
  get #double(): number {
    return this.args.count * 2;
  }

  <template>
    <TagList @tags={{array "a" "b"}} />
    <Sorter @sort={{hash key="date" dir="desc"}} />
    <Badge @label={{concat @count " new"}} />
    <People @people={{array "Tom" "Katie" @person}} />
  </template>
}
