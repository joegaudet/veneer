import Component from '@glimmer/component';
import { TagList, Sorter, Badge, Greet, People, List, Save } from './parts.gts';

export default class Forms extends Component<{ Args: { count: number; person: string } }> {
  #target = 'world';

  <template>
    <TagList @tags={{["a", "b"]}} />
    <Sorter @sort={{ {key: "date", dir: "desc"} }} />
    <Badge @label={{`${@count} new`}} />
    <People @people={{["Tom" "Katie" @person]}} />
    <Greet @greeting={{hello="Hello" target="world"}} />
    <p>Hello {{this.#target}}</p>
    <List @items={{["alpha", "bravo"]}} /><div style="color: red"></div>
    <Save @onSave={{[(action "save")]}} @label={{this.#target}} />
  </template>
}
