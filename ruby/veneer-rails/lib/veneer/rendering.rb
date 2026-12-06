# frozen_string_literal: true

require "action_controller"
require "active_support/concern"
require "active_support/core_ext/object/json"
require_relative "../veneer"
require_relative "helper"

module Veneer
  # The views of the gem: the layout "veneer" and the template "veneer/page".
  VIEW_PATH = File.expand_path("../../app/views", __dir__)

  # The page that the layout helpers write: the head HTML, the body HTML and the state.
  Page = Data.define(:head, :body, :state)

  # The headers of the request that go to the sidecar: the headers of
  # Veneer.config.forward_headers that the request has, with names in lower case. No request
  # (nil) gives no headers.
  def self.forwarded_headers(request)
    return {} if request.nil?

    config.forward_headers.each_with_object({}) do |name, headers|
      value = request.headers[name]
      headers[name] = value unless value.nil?
    end
  end

  # A controller concern. It renders a page of the Ember app through the render sidecar.
  #
  #   class PostsController < ApplicationController
  #     include Veneer::Rendering
  #
  #     def show
  #       post = Post.find(params[:id])
  #       render_veneer(props: { post: PostSerializer.new(post) })
  #     end
  #   end
  module Rendering
    extend ActiveSupport::Concern

    included do
      # The app views come first, so an app can replace each view of the gem.
      append_view_path(Veneer::VIEW_PATH) unless view_paths.any? { |path| path.to_s == Veneer::VIEW_PATH }
      helper Veneer::Helper
      helper_method :veneer_page
    end

    private

    # Renders the page of the Ember app for this request.
    #
    # - props: the data of the page. Rails converts it with as_json, so it can hold models and
    #   serializers. The result must be a Hash. The props are in the page source: send only
    #   data that the user may see.
    # - status: the HTTP status of the response. Without it, the status of the sidecar applies,
    #   for example 404 when no route of the app matches.
    # - layout: the layout. The default is Veneer.config.layout. false renders no layout.
    #
    # The sidecar gets request.fullpath, the request headers of Veneer.config.forward_headers
    # and the props. When the app redirects, the action redirects to the same path. When the
    # sidecar is not available and Veneer.config.fallback is true, the action renders the layout
    # with an empty body and the state tag: the Ember app renders the page in the browser.
    def render_veneer(props: {}, status: nil, layout: Veneer.config.layout)
      props = props.as_json
      raise ArgumentError, "render_veneer: props must be a Hash" unless props.is_a?(Hash)

      url = request.fullpath
      begin
        result = Veneer::Client.new.render(url:, headers: Veneer.forwarded_headers(request), props:)
      rescue Veneer::Unavailable => error
        raise unless Veneer.config.fallback

        logger&.warn("veneer: the sidecar is not available (#{error.message}). " \
                     "The page renders in the browser only.")
        page = Page.new(head: "", body: "", state: { "url" => url, "props" => props })
        return veneer_render_page(page, status: status || 200, layout:)
      end

      result.headers.each { |name, value| response.headers[name] = value unless name == "location" }
      if result.redirect?
        # The location is a path on this site. Rails refuses a location on a different host.
        redirect_to result.location, status: result.status, allow_other_host: false
      else
        page = Page.new(head: result.head, body: result.body, state: result.state)
        veneer_render_page(page, status: status || result.status, layout:)
      end
    end

    # The page of render_veneer, for the layout helpers. nil before render_veneer.
    def veneer_page
      @veneer_page
    end

    def veneer_render_page(page, status:, layout:)
      @veneer_page = page
      render template: "veneer/page", layout:, status:, formats: [:html]
    end
  end
end
