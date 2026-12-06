import AuthorBadge from './author-badge'

<template>
  <li class="comment" id="comment-{{@comment.id}}">
    <AuthorBadge @author={{@comment.author}} />
    <p>{{@comment.text}}</p>
  </li>
</template>
