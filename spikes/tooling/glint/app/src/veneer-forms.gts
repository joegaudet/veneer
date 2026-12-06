import Component from '@glimmer/component';
import { TagList, Sorter, Badge, Greet, People } from './parts.gts';

export default class VeneerForms extends Component<{ Args: { count: number; person: string } }> {
  #target = 'world';
  get #double(): number {
    return this.args.count * 2;
  }

  <template>
    <TagList @tags={{["a", "b"]}} />
    <Sorter @sort={{ {key: "date", dir: "desc"} }} />
    <Badge @label={{`${@count} new`}} />
    <People @people={{["Tom" "Katie" @person]}} />
    <Greet @greeting={{hello="Hello" target="world"}} />
    <Greet @greeting={{if @count (hello="Good night" target="sky") (hello="Hi" target="air")}} />
    <p>Hello {{this.#target}} {{this.#double}}</p>
  </template>
}
