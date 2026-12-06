// The benchmark blog in React: one component for each component of bench/shared (the .gjs files),
// with the same markup, so the HTML check of the harness passes. The routes get their data as
// props, as the routes of the Veneer variant do.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function AuthorBadge({ author }) {
  const initials = author.name
    .split(' ')
    .map(part => part[0])
    .join('')
  return (
    <span className="author">
      <span className="avatar" aria-hidden="true">
        {initials}
      </span>
      <span className="name">{author.name}</span>
      <span className="handle">@{author.handle}</span>
    </span>
  )
}

function TagPill({ name }) {
  return (
    <a className="tag" href={`/tags/${name}`}>
      #{name}
    </a>
  )
}

function TagList({ tags }) {
  return (
    <ul className="tags">
      {tags.map(tag => (
        <li key={tag}>
          <TagPill name={tag} />
        </li>
      ))}
    </ul>
  )
}

function PostMeta({ post }) {
  const [year, month, day] = post.published.split('-')
  return (
    <p className="meta">
      <AuthorBadge author={post.author} />
      <time
        dateTime={post.published}
      >{`${MONTHS[Number(month) - 1]} ${Number(day)}, ${year}`}</time>
      <span className="comment-count">{post.commentCount} comments</span>
    </p>
  )
}

function PostRow({ post }) {
  const excerpt = post.excerpt.length > 120 ? `${post.excerpt.slice(0, 117)}...` : post.excerpt
  return (
    <article className="post-row">
      <h2>
        <a href={`/posts/${post.id}`}>{post.title}</a>
      </h2>
      <PostMeta post={post} />
      <p className="excerpt">{excerpt}</p>
      <TagList tags={post.tags} />
    </article>
  )
}

function PostArticle({ post }) {
  return (
    <article className="post">
      <h1>{post.title}</h1>
      <PostMeta post={post} />
      <TagList tags={post.tags} />
      <div className="body">
        {post.body.map((paragraph, index) => (
          <p key={index}>{paragraph}</p>
        ))}
      </div>
    </article>
  )
}

function CommentItem({ comment }) {
  return (
    <li className="comment" id={`comment-${comment.id}`}>
      <AuthorBadge author={comment.author} />
      <p>{comment.text}</p>
    </li>
  )
}

function CommentList({ comments }) {
  return (
    <section className="comments">
      <h2>{comments.length} comments</h2>
      <ol>
        {comments.map(comment => (
          <CommentItem key={comment.id} comment={comment} />
        ))}
      </ol>
    </section>
  )
}

function RelatedPosts({ posts }) {
  return (
    <aside className="related">
      <h2>Related posts</h2>
      <ul>
        {posts.map(post => (
          <li key={post.id}>
            <a href={`/posts/${post.id}`}>{post.title}</a>
            <AuthorBadge author={post.author} />
          </li>
        ))}
      </ul>
    </aside>
  )
}

function SiteHeader() {
  return (
    <header className="site-header">
      <a className="brand" href="/">
        Bench blog
      </a>
      <nav>
        <a href="/posts">Posts</a>
        <a href="/about">About</a>
      </nav>
    </header>
  )
}

function SiteFooter() {
  return (
    <footer className="site-footer">
      <p>A small blog for the server render benchmark of Veneer.</p>
    </footer>
  )
}

function About() {
  return (
    <article className="about">
      <h1>About this blog</h1>
      <p>This blog is the test app of the server render benchmark of Veneer.</p>
      <p>The same templates, components and data render with FastBoot and with Veneer.</p>
      <ul>
        <li>The list page shows 100 posts.</li>
        <li>The page of a post shows the post, its comments and related posts.</li>
        <li>This page has no data.</li>
      </ul>
    </article>
  )
}

function Posts({ posts }) {
  return (
    <>
      <h1>Posts</h1>
      <p className="count">{posts.length} posts</p>
      <div className="post-list">
        {posts.map(post => (
          <PostRow key={post.id} post={post} />
        ))}
      </div>
    </>
  )
}

function Post({ model }) {
  return (
    <>
      <PostArticle post={model.post} />
      <CommentList comments={model.post.comments} />
      <RelatedPosts posts={model.related} />
    </>
  )
}

/** The route of a path: its component, or null for a path with no route (404). */
export function route(path, props) {
  if (path === '/about') return <About />
  if (path === '/posts') return <Posts posts={props.posts} />
  if (/^\/posts\/[^/]+$/.test(path) && props.post) return <Post model={props.post} />
  return null
}

/** The application template: the header, the page and the footer. */
export function App({ page }) {
  return (
    <>
      <SiteHeader />
      <main>{page}</main>
      <SiteFooter />
    </>
  )
}
