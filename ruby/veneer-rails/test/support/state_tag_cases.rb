# frozen_string_literal: true

# The cases of test/veneer/state_tag_test.rb. Each case is a state and the tag that
# stateScript() of @veneer-ts/ssr makes for the same JSON value. Veneer.state_tag must give the
# same bytes.
#
# The values are strings, integers, booleans, nil, arrays and hashes only. Ruby writes a float
# in a different form (1.0 in Ruby, 1 in JS), and JS puts integer keys ("2") first in an object.
#
# To make the tags again, build the packages (pnpm build in the root of the monorepo), put
# Node 24 on the PATH, and run `bundle exec rake state_tag_fixtures`. The task sends each state
# to stateScript() in Node and prints each tag as a Ruby string. Copy the tags into this file.
module StateTagCases
  ALL = {
    "a number" => {
      state: { url: "/", props: { n: 1 } },
      tag:
        "<script type=\"application/json\" id=\"veneer-state\">{\"url\":\"/\",\"props\":{\"n\":1}}</script>"
    },
    "a prop that tries to close the script tag" => {
      state: { url: "/", props: { a: "</script>& \u2028 \u2029" } },
      tag:
        "<script type=\"application/json\" id=\"veneer-state\">{\"url\":\"/\",\"props\":{\"a\":\"\\u003c/script\\u003e\\u0026 \\u2028 \\u2029\"}}</script>"
    },
    "HTML in the url and in the props" => {
      state: {
        url: "/posts/1?tab=comments&sort=new",
        props: { comment: "<!-- <script>alert(1)</script> -->", html: "<b>&amp;</b>" }
      },
      tag:
        "<script type=\"application/json\" id=\"veneer-state\">{\"url\":\"/posts/1?tab=comments\\u0026sort=new\",\"props\":{\"comment\":\"\\u003c!-- \\u003cscript\\u003ealert(1)\\u003c/script\\u003e --\\u003e\",\"html\":\"\\u003cb\\u003e\\u0026amp;\\u003c/b\\u003e\"}}</script>"
    },
    "each JSON type" => {
      state: {
        url: "/types",
        props: {
          string: "text",
          zero: 0,
          negative: -42,
          large: 9_007_199_254_740_991,
          yes: true,
          no: false,
          none: nil,
          list: [1, "two", [3], { four: 4 }],
          empty_list: [],
          empty_object: {},
          nested: { a: { b: { c: "d" } } }
        }
      },
      tag:
        "<script type=\"application/json\" id=\"veneer-state\">{\"url\":\"/types\",\"props\":{\"string\":\"text\",\"zero\":0,\"negative\":-42,\"large\":9007199254740991,\"yes\":true,\"no\":false,\"none\":null,\"list\":[1,\"two\",[3],{\"four\":4}],\"empty_list\":[],\"empty_object\":{},\"nested\":{\"a\":{\"b\":{\"c\":\"d\"}}}}}</script>"
    },
    "escapes and Unicode" => {
      state: {
        url: "/caf%C3%A9",
        props: {
          quote: "\"q\"",
          backslash: "a\\b",
          slash: "a/b",
          controls: "\u0000\u0001\b\t\n\v\f\r\u001f",
          delete: "\u007f",
          accents: "caf\u00e9",
          cjk: "\u65e5\u672c\u8a9e",
          emoji: "\u{1f600}",
          separators: "a\u2028b\u2029c"
        }
      },
      tag:
        "<script type=\"application/json\" id=\"veneer-state\">{\"url\":\"/caf%C3%A9\",\"props\":{\"quote\":\"\\\"q\\\"\",\"backslash\":\"a\\\\b\",\"slash\":\"a/b\",\"controls\":\"\\u0000\\u0001\\b\\t\\n\\u000b\\f\\r\\u001f\",\"delete\":\"\u007F\",\"accents\":\"caf\u00E9\",\"cjk\":\"\u65E5\u672C\u8A9E\",\"emoji\":\"\u{1F600}\",\"separators\":\"a\\u2028b\\u2029c\"}}</script>"
    },
    "string keys, as the sidecar sends them" => {
      state: { "url" => "/posts/3", "props" => { "post" => { "title" => "From Rails" } } },
      tag:
        "<script type=\"application/json\" id=\"veneer-state\">{\"url\":\"/posts/3\",\"props\":{\"post\":{\"title\":\"From Rails\"}}}</script>"
    },
    "no props" => {
      state: { url: "/", props: {} },
      tag:
        "<script type=\"application/json\" id=\"veneer-state\">{\"url\":\"/\",\"props\":{}}</script>"
    }
  }.freeze
end
