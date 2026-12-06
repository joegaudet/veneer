import TagPill from './tag-pill'

<template>
  <ul class="tags">
    {{#each @tags as |tag|}}
      <li><TagPill @name={{tag}} /></li>
    {{/each}}
  </ul>
</template>
