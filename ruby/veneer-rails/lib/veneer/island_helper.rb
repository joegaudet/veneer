# frozen_string_literal: true

require "active_support/lazy_load_hooks"
require "active_support/core_ext/object/json"
require_relative "../veneer"
require_relative "rendering"

module Veneer
  # The view helper veneer_island. The gem adds it to each view of the app (see the load hook at
  # the end of this file), also to the views of a controller with no Veneer::Rendering.
  #
  #   <%= veneer_island "PostCard", post: PostSerializer.new(@post) %>
  module IslandHelper
    # The markup of one island: the server HTML of an Ember component and its props. The Ember
    # app boots the island in the browser with bootIslands() of @veneer-ts/ember.
    #
    # - name: the name of the island in the sidecar module, for example "PostCard". It must match
    #   Veneer::ISLAND_NAME.
    # - props: the args of the component. Rails converts them with as_json, so they can hold
    #   models and serializers. The result must be a Hash. The props are in the page source: send
    #   only data that the user may see.
    #
    # The sidecar gets the request headers of Veneer.config.forward_headers. When the sidecar is
    # not available and Veneer.config.fallback is true, the helper gives the markup with an empty
    # body and writes a warning to the log: the island then renders in the browser only. When the
    # sidecar refuses the request (4xx), for example for an unknown island, the helper raises
    # Veneer::RenderError.
    def veneer_island(name, props = {})
      name = Veneer.island_name(name)
      props = props.as_json
      raise ArgumentError, "veneer_island: props must be a Hash" unless props.is_a?(Hash)

      begin
        headers = Veneer.forwarded_headers(request)
        Veneer::Client.new.island(name:, props:, headers:).html_safe
      rescue Veneer::Unavailable => error
        raise unless Veneer.config.fallback

        # logger is the logger of the controller: ActionView::Helpers::ControllerHelper#logger
        # (actionview/lib/action_view/helpers/controller_helper.rb).
        logger&.warn("veneer: the sidecar is not available (#{error.message}). " \
                     "The island #{name} renders in the browser only.")
        Veneer.island_markup(name, props, "")
      end
    end
  end
end

# ActionView::Base runs the :action_view load hooks when it loads
# (actionview/lib/action_view/base.rb: ActiveSupport.run_load_hooks(:action_view, self)).
# See https://api.rubyonrails.org/classes/ActiveSupport/LazyLoadHooks.html
ActiveSupport.on_load(:action_view) { include Veneer::IslandHelper }
