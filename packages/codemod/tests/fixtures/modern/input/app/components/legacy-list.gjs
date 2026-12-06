import { hash } from './utils/my-hash';

// This module imports a different hash, so the (hash) call stays.
<template>
  {{#let (hash items=(array 1 2 3)) as |list|}}
    {{list.items.length}}
  {{/let}}
</template>
