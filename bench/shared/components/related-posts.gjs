import AuthorBadge from './author-badge'

<template>
  <aside class="related">
    <h2>Related posts</h2>
    <ul>
      {{#each @posts as |post|}}
        <li>
          <a href="/posts/{{post.id}}">{{post.title}}</a>
          <AuthorBadge @author={{post.author}} />
        </li>
      {{/each}}
    </ul>
  </aside>
</template>
