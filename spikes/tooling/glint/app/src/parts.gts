import Component from '@glimmer/component';

export interface SortSpec {
  key: string;
  dir: 'asc' | 'desc';
}

export const TagList = <template>
  {{#each @tags as |tag|}}<i>{{tag}}</i>{{/each}}
</template> satisfies import('@ember/component/template-only').TOC<{ Args: { tags: string[] } }>;

export const Sorter = <template>{{@sort.key}} {{@sort.dir}}</template> satisfies import('@ember/component/template-only').TOC<{
  Args: { sort: SortSpec };
}>;

export const Badge = <template>{{@label}}</template> satisfies import('@ember/component/template-only').TOC<{
  Args: { label: string };
}>;

export const Greet = <template>{{@greeting.hello}} {{@greeting.target}}</template> satisfies import('@ember/component/template-only').TOC<{
  Args: { greeting: { hello: string; target: string } };
}>;

export class People extends Component<{ Args: { people: string[] } }> {
  <template>{{#each @people as |p|}}{{p}}{{/each}}</template>
}
