# frozen_string_literal: true

require "json"

module Veneer
  # The id of the state script. The veneer service of @veneer-ts/ember reads the tag with this id
  # (packages/ember/src/services/veneer.ts). It is STATE_ID of @veneer-ts/ssr.
  STATE_ID = "veneer-state"

  # The characters that the JSON of the tag escapes, as stateScript() of @veneer-ts/ssr does
  # (packages/ssr/src/state.ts). A prop with "</script>" then cannot close the tag.
  STATE_UNSAFE = /[<>&\u2028\u2029]/

  # The state as a <script type="application/json" id="veneer-state"> tag for the page. The tag
  # has the same bytes as stateScript() of @veneer-ts/ssr for the same JSON value.
  #
  # state is a Hash: { url: "/posts/1", props: { ... } }, or the state of a Veneer::Result. Its
  # values must be JSON values. Floats are written in the Ruby form (1.0), not in the JS form (1);
  # the browser reads the same number.
  #
  # With Active Support, the tag is html_safe.
  def self.state_tag(state)
    json = JSON.generate(state).gsub(STATE_UNSAFE) { |char| format("\\u%04x", char.ord) }
    tag = %(<script type="application/json" id="#{STATE_ID}">#{json}</script>)
    tag.respond_to?(:html_safe) ? tag.html_safe : tag
  end
end
