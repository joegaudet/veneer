# frozen_string_literal: true

require "action_controller"
require "active_support/concern"
require "active_support/core_ext/object/json"
require "veneer"
require_relative "layout"
require_relative "helper"

module Veneer
  # The views of the gem: the layout "veneer" and the template "veneer/page".
  VIEW_PATH = File.expand_path("../../app/views", __dir__)

  # The page that the layout helpers write: the head HTML, the body HTML and the state.
  Page = Data.define(:head, :body, :state)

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
    #
    # When the Accept header asks for the props-only answer (Veneer.wants_props?), no request goes
    # to the sidecar: the action answers Veneer.props_answer with the state of the page (the URL,
    # the props and the CSRF token) and the status argument, or 200. Rails adds the charset to the
    # content type and X-Requested-With to the Vary header.
    #
    # When the URL of the request is not a path on this site (Veneer.site_path?, for example
    # "//host/x"), the action answers 404 and no request goes to the sidecar. The HTML page has
    # Accept in its Vary header, also when the format comes from the URL (/posts/1.html).
    def render_veneer(props: {}, status: nil, layout: Veneer.config.layout)
      props = props.as_json
      raise ArgumentError, "render_veneer: props must be a Hash" unless props.is_a?(Hash)
      # The router of Rails changes "//" in the path to "/": original_fullpath is the URL of the
      # request (ActionDispatch::Request#original_fullpath, ORIGINAL_FULLPATH of
      # railties-8.1.4.1/lib/rails/application.rb).
      return render(plain: "Not Found", status: :not_found) unless Veneer.site_path?(request.original_fullpath)

      if Veneer.wants_props?(request.headers["Accept"])
        return veneer_render_props(veneer_state({ "url" => request.fullpath, "props" => props }), status || 200)
      end

      # Veneer.render_page (the core gem) gives the result of the sidecar, or the result of the
      # fallback (Veneer::Result.fallback: status 200, an empty body and the props).
      result = Veneer.render_page(url: request.fullpath, headers: Veneer.forwarded_headers(request), props:) do |error|
        logger&.warn("veneer: the sidecar is not available (#{error.message}). " \
                     "The page renders in the browser only.")
      end

      result.headers.each { |name, value| response.headers[name] = value unless name == "location" }
      if result.redirect?
        # The location is a path on this site. Rails refuses a location on a different host.
        redirect_to result.location, status: result.status, allow_other_host: false
      else
        page = Page.new(head: result.head, body: result.body, state: veneer_state(result.state))
        veneer_render_page(page, status: status || result.status, layout:)
      end
    end

    # The state, with the CSRF token of the session after the props when the app has forgery
    # protection. The server functions of the Ember app send it in X-CSRF-Token.
    def veneer_state(state)
      protect_against_forgery? ? state.merge("csrf" => form_authenticity_token) : state
    end

    # The page of render_veneer, for the layout helpers. nil before render_veneer.
    def veneer_page
      @veneer_page
    end

    # The props-only answer, as Veneer::FunctionsController#veneer_json renders JSON.
    def veneer_render_props(state, status)
      answer_status, headers, json = Veneer.props_answer(state, status)
      response.cache_control.replace(no_store: true)
      response.headers["Vary"] = headers.fetch("vary")
      render body: json, status: answer_status, content_type: headers.fetch("content-type")
    end

    def veneer_render_page(page, status:, layout:)
      @veneer_page = page
      veneer_vary_accept
      render template: "veneer/page", layout:, status:, formats: [:html]
    end

    # Adds Accept to the Vary header: the same URL gives the props-only answer for another Accept
    # header. Rails adds it only when the format comes from the Accept header (_set_vary_header in
    # actionpack-8.1.4.1/lib/action_controller/metal/rendering.rb), not for /posts/1.html or with
    # ignore_accept_header.
    def veneer_vary_accept
      names = response.headers["Vary"].to_s.split(",").map(&:strip).reject(&:empty?)
      return if names.include?("*") || names.any? { |name| name.casecmp?("Accept") }

      response.headers["Vary"] = [*names, "Accept"].join(", ")
    end
  end
end
