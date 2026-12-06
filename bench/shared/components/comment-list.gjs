import CommentItem from './comment-item'

<template>
  <section class="comments">
    <h2>{{@comments.length}} comments</h2>
    <ol>
      {{#each @comments as |comment|}}
        <CommentItem @comment={{comment}} />
      {{/each}}
    </ol>
  </section>
</template>
