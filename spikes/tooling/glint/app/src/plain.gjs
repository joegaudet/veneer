import { concat } from '@ember/helper';

export const Hello = <template>{{concat "a" `${@who}!`}} {{#each ["x" "y"] as |i|}}{{i}}{{/each}}</template>;
