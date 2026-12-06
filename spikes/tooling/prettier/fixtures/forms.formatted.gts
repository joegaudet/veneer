import Component from "@glimmer/component";

export default class Forms extends Component<{
  Args: { count: number; person: string };
}> {
  #target = "world";

  <template>
    <TagList @tags={{["a", "b"]}} />
    <Sorter @sort={{ { key: "date", dir: "desc" } }} />
    <Badge @label={{`${@count} new`}} />
    <People @people={{["Tom" "Katie" @person]}} />
    <Greet @greeting={{hello="Hello" target="world"}} />
    <p>Hello {{this.#target}} {{this.[#literal]}}</p>
  </template>
}
