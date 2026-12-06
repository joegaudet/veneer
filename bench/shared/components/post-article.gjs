import PostMeta from './post-meta'
import TagList from './tag-list'

<template>
  <article class="post">
    <h1>{{@post.title}}</h1>
    <PostMeta @post={{@post}} />
    <TagList @tags={{@post.tags}} />
    <div class="body">
      {{#each @post.body as |paragraph|}}
        <p>{{paragraph}}</p>
      {{/each}}
    </div>
  </article>
</template>
