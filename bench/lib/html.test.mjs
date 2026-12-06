import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  compareAnswers,
  fastbootParts,
  normalizeWhitespace,
  reactParts,
  veneerParts,
} from './html.mjs'

const fastboot = (body, shoebox = '') =>
  '<!DOCTYPE html><html><head><meta name="fastboot-app/config/environment" content="x" /></head>' +
  '<body>\n    <script type="x/boundary" id="fastboot-body-start"></script>' +
  `${body}${shoebox}<script type="x/boundary" id="fastboot-body-end"></script>\n` +
  '<script src="/assets/vendor.js"></script></body></html>'

const veneer = (body, props = {}) =>
  '<!DOCTYPE html>\n<html>\n  <head>\n    <meta charset="utf-8">\n  </head>\n' +
  `  <body>${body}<script type="application/json" id="veneer-state">` +
  `${JSON.stringify({ url: '/posts', props })}</script></body>\n</html>`

test('fastbootParts keeps the part between the boundary markers, and reads the shoebox', () => {
  const shoebox = '<script type="fastboot/shoebox" id="shoebox-posts">[{"id":"1"}]</script>'
  assert.deepEqual(fastbootParts(fastboot('<main>Hi</main>', shoebox)), {
    body: '<main>Hi</main>',
    data: { posts: [{ id: '1' }] },
  })
})

test('fastbootParts refuses an answer with no boundary markers', () => {
  assert.throws(() => fastbootParts('<html><body>Hi</body></html>'), /boundary markers/)
})

test('veneerParts keeps the body, and reads the props of the state script', () => {
  assert.deepEqual(veneerParts(veneer('<main>Hi</main>', { posts: [{ id: '1' }] })), {
    body: '<main>Hi</main>',
    data: { posts: [{ id: '1' }] },
  })
})

test('veneerParts refuses an answer with no state script', () => {
  assert.throws(() => veneerParts('<html><body>Hi</body></html>'), /state script/)
})

test('normalizeWhitespace changes white space only', () => {
  assert.equal(normalizeWhitespace('\n <p>\n  a   b\n</p>  <p>c</p>\n'), '<p> a b </p><p>c</p>')
})

test('compareAnswers accepts the same HTML and data, and tells if the bytes are the same', () => {
  const data = { posts: [{ id: '1' }] }
  const shoebox = `<script type="fastboot/shoebox" id="shoebox-posts">${JSON.stringify(data.posts)}</script>`
  const same = compareAnswers('posts', {
    fastboot: fastboot('<main><p>a</p></main>', shoebox),
    veneer: veneer('<main><p>a</p></main>', data),
  })
  assert.equal(same.sameBytesBeforeWhitespace, true)
  assert.equal(same.renderedBytes, '<main><p>a</p></main>'.length)
  const spaces = compareAnswers('posts', {
    fastboot: fastboot('<main>\n  <p>a</p></main>', shoebox),
    veneer: veneer('<main><p>a</p></main>', data),
  })
  assert.equal(spaces.sameBytesBeforeWhitespace, false)
})

test('compareAnswers refuses different HTML, and shows the place of the difference', () => {
  assert.throws(
    () =>
      compareAnswers('about', {
        fastboot: fastboot('<main><p>a</p></main>'),
        veneer: veneer('<main><p>b</p></main>'),
      }),
    /about: veneer renders different HTML than fastboot at character 9/,
  )
})

test('compareAnswers refuses different data', () => {
  const shoebox = '<script type="fastboot/shoebox" id="shoebox-posts">[1]</script>'
  assert.throws(
    () =>
      compareAnswers('posts', {
        fastboot: fastboot('<main></main>', shoebox),
        veneer: veneer('<main></main>', { posts: [2] }),
      }),
    /puts different data in the page/,
  )
})

const react = (body, props = {}) =>
  '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>' +
  `<div id="root">${body}</div><script type="application/json" id="react-data">` +
  `${JSON.stringify(props)}</script><script type="module" src="/assets/app.js"></script></body></html>`

test('reactParts keeps the root, removes the text markers of React, and reads its data', () => {
  assert.deepEqual(reactParts(react('<p>@<!-- -->ada</p><p>100<!-- --> posts</p>', { n: 1 })), {
    body: '<p>@ada</p><p>100 posts</p>',
    data: { n: 1 },
  })
})

test('reactParts refuses an answer with no root or no data script', () => {
  assert.throws(() => reactParts('<html><body><p>Hi</p></body></html>'), /root/)
  assert.throws(
    () => reactParts('<html><body><div id="root"><p>Hi</p></div></body></html>'),
    /data/,
  )
})

test('compareAnswers compares React with the Ember variants', () => {
  const props = { posts: [{ id: '1' }] }
  const facts = compareAnswers('/posts', {
    veneer: veneer('<main>@ada</main>', props),
    react: react('<main>@<!-- -->ada</main>', props),
  })
  assert.equal(facts.answerBytes.react > 0, true)
  assert.throws(
    () =>
      compareAnswers('/posts', {
        veneer: veneer('<main>a</main>', props),
        react: react('<main>b</main>', props),
      }),
    /react renders different HTML/,
  )
})

test('reactParts writes the dateTime attribute of React in lower case, as HTML reads it', () => {
  assert.equal(
    reactParts(react('<time dateTime="2026-01-01">Jan 1</time>')).body,
    '<time datetime="2026-01-01">Jan 1</time>',
  )
})
