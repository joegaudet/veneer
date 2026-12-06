# frozen_string_literal: true

require_relative "state"

module Veneer
  # The form of the name of an island. The name goes into the markup with no escape, so each
  # other name is an error. It is the same pattern as in islandMarkup() of @veneer-ts/ssr.
  ISLAND_NAME = /\A[A-Za-z][A-Za-z0-9_.-]*\z/

  # The markup of an island: one Ember component that the page renders on the server and that
  # the browser boots with bootIslands() of @veneer-ts/ember.
  #
  #   Veneer.island_markup("PostCard", { post: { title: "Hello" } }, "<article>Hello</article>")
  #   # => <div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>
  #   #    {"post":{"title":"Hello"}}</script><div data-veneer-root><article>Hello</article></div></div>
  #   #    (one line)
  #
  # - name: the name of the island, for example "PostCard". It must match ISLAND_NAME.
  # - props: a Hash of JSON values. The JSON has the escapes of the state tag (Veneer.script_json).
  # - body: the HTML of the component from the sidecar, or "" in the fallback. The markup has it
  #   as it is.
  #
  # The markup has the same bytes as islandMarkup() of @veneer-ts/ssr for the same input. Raises
  # ArgumentError for a bad name, props that are not a Hash, or a body that is not a String.
  # With Active Support, the markup is html_safe.
  def self.island_markup(name, props, body)
    name = island_name(name)
    props = island_props(props)
    raise ArgumentError, "the body of an island must be a String" unless body.is_a?(String)

    html_safe(
      %(<div data-veneer-island="#{name}">) +
      %(<script type="application/json" data-veneer-props>#{script_json(props)}</script>) +
      %(<div data-veneer-root>#{body}</div></div>)
    )
  end

  # The name of an island as a String. A Symbol is a name too. Raises ArgumentError when the
  # name does not match ISLAND_NAME.
  def self.island_name(name)
    name = name.to_s if name.is_a?(Symbol)
    unless name.is_a?(String) && ISLAND_NAME.match?(name)
      raise ArgumentError,
            "the name of an island must match /^[A-Za-z][A-Za-z0-9_.-]*$/, for example \"PostCard\". " \
            "The name is #{name.inspect}."
    end

    name
  end

  # The props of an island. Raises ArgumentError when they are not a Hash (a JSON object).
  def self.island_props(props)
    raise ArgumentError, "the props of an island must be a Hash (a JSON object)" unless props.is_a?(Hash)

    props
  end
end
