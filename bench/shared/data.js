// The data of the benchmark blog: 100 posts, with authors, tags, paragraphs and comments. The
// data is in memory and the same in each process (no random values, no clock). FastBoot reads it
// in the model hook of a route. The Veneer host reads it before it calls the renderer, and sends
// it as props.

const AUTHORS = [
  { id: 'ada', name: 'Ada Lovelace', handle: 'ada' },
  { id: 'grace', name: 'Grace Hopper', handle: 'grace' },
  { id: 'alan', name: 'Alan Turing', handle: 'alan' },
  { id: 'edsger', name: 'Edsger Dijkstra', handle: 'ewd' },
  { id: 'barbara', name: 'Barbara Liskov', handle: 'liskov' },
]

const TAGS = ['ember', 'glimmer', 'ssr', 'node', 'rails', 'django', 'performance', 'testing']

// 41 different words (a prime number of words, so each step gives a different order).
const WORDS = (
  'server render page app browser script first paint content search engine person router ' +
  'state route model template component data host props sidecar rails django node ember ' +
  'glimmer markup document request answer status shoebox boot visit instance cache list ' +
  'post island hydrate'
).split(' ')

const MONTHS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12']

/** `count` words from the word list, from position `seed`. */
function words(seed, count) {
  const out = []
  for (let i = 0; i < count; i++) out.push(WORDS[(seed * 7 + i * 5) % WORDS.length])
  return out.join(' ')
}

/** A sentence: the first letter in upper case, and a full stop. */
function sentence(seed, count) {
  const text = words(seed, count)
  return `${text[0].toUpperCase()}${text.slice(1)}.`
}

function makePost(index) {
  const id = String(index + 1)
  const author = AUTHORS[index % AUTHORS.length]
  const tags = [0, 1, 2].map(offset => TAGS[(index + offset * 3) % TAGS.length])
  const body = [0, 1, 2, 3, 4].map(part => `${sentence(index + part, 24)} ${sentence(part, 18)}`)
  const comments = [0, 1, 2, 3, 4, 5, 6, 7].map(number => ({
    id: `${id}-${number + 1}`,
    author: AUTHORS[(index + number + 1) % AUTHORS.length],
    text: sentence(index * 3 + number, 14),
  }))
  return {
    id,
    title: `${sentence(index, 5).slice(0, -1)} (part ${id})`,
    author,
    published: `2026-${MONTHS[index % 12]}-${String((index % 28) + 1).padStart(2, '0')}`,
    tags,
    excerpt: sentence(index + 11, 40),
    body,
    comments,
  }
}

const POSTS = Array.from({ length: 100 }, (_, index) => makePost(index))

/** The fields of a post that the list page shows. */
const summary = post => ({
  id: post.id,
  title: post.title,
  author: post.author,
  published: post.published,
  tags: post.tags,
  excerpt: post.excerpt,
  commentCount: post.comments.length,
})

const SUMMARIES = POSTS.map(summary)

/** The data of `/posts`: a summary of each post (100 posts). */
export function listPosts() {
  return SUMMARIES
}

const DETAILS = new Map(
  POSTS.map((post, index) => [
    post.id,
    {
      post: { ...post, commentCount: post.comments.length },
      related: [1, 2, 3].map(step => SUMMARIES[(index + step * 7) % SUMMARIES.length]),
    },
  ]),
)

/**
 * The data of `/posts/:id`: the post, its comments, and three related posts. Undefined for an
 * unknown id.
 */
export function findPost(id) {
  return DETAILS.get(id)
}
