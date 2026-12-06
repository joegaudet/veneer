import CommentList from '../components/comment-list'
import PostArticle from '../components/post-article'
import RelatedPosts from '../components/related-posts'

// The page of one post. @model is `{ post, related }` (findPost of data.js).
<template>
  <PostArticle @post={{@model.post}} />
  <CommentList @comments={{@model.post.comments}} />
  <RelatedPosts @posts={{@model.related}} />
</template>
