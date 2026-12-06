import { array, concat, fn, hash } from '@ember/helper';
import { on } from '@ember/modifier';
import Badge from './badge';

// A card with the badges of a profile. The (array) in this comment does not change.
<template>
  <div class="profile-card" title={{concat "Profile of " @name}}>
    {{#each (array "admin" "editor") as |role|}}
      <Badge @role={{role}} @style={{hash color="blue" size=(array 1 2)}} />
    {{/each}}
    <button type="button" {{on "click" (fn @onSelect (hash id=@id name=@name))}}>
      Select
    </button>
  </div>
</template>
