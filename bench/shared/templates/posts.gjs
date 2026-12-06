import PostRow from '../components/post-row'

// The list page. @model is the list of post summaries (100 posts).
<template>
  <h1>Posts</h1>
  <p class="count">{{@model.length}} posts</p>
  <div class="post-list">
    {{#each @model as |post|}}
      <PostRow @post={{post}} />
    {{/each}}
  </div>
</template>
