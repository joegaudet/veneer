// The header of each page. Plain links, not <LinkTo>: <LinkTo> writes an Ember id (`ember123`)
// that is different in each process, so the HTML of two variants would not be the same.
<template>
  <header class="site-header">
    <a class="brand" href="/">Bench blog</a>
    <nav>
      <a href="/posts">Posts</a>
      <a href="/about">About</a>
    </nav>
  </header>
</template>
