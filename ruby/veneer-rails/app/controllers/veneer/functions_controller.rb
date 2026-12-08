# frozen_string_literal: true

module Veneer
  # The controller of the route of veneer_functions: POST /_veneer/fn/:name. It inherits from the
  # ApplicationController of the app, so its filters and methods (for example current_user) apply
  # to each call. A function calls a method of the controller as a method of its own.
  #
  # The checks, before the filters of the app. With forgery protection (a csrf host): the Origin
  # header, when present, must be the site (request.base_url) or an origin of
  # Veneer.config.allowed_origins, and the CSRF token of the session must be in the X-CSRF-Token
  # header (403). With no forgery protection (an origin host, also an ActionController::API app):
  # the Origin header must be present and allowed, and the header Veneer-Function: 1 must be
  # present (403). Then the checks of Veneer::Functions.answer.
  #
  # A function of Veneer.config.js_functions_manifest goes to the sidecar after the same checks,
  # with the context of Veneer.config.function_context (see Veneer::JsFunctions.forward).
  #
  # The controller checks the token itself, from the header only: the check of Rails reads the
  # params, and the params would read the body before the size check. (A filter of the app that
  # reads params gets an empty Hash.)
  class FunctionsController < ::ApplicationController
    # An ActionController::API app has no forgery protection: it gets the checks of an origin host.
    skip_forgery_protection if respond_to?(:skip_forgery_protection)
    wrap_parameters false if respond_to?(:wrap_parameters)
    prepend_before_action :veneer_check_request

    def answer
      classes = request.path_parameters.fetch(:veneer_functions).split(",").map(&:constantize)
      status, json = Veneer::Functions.answer(
        Veneer::Functions.table(classes), name: request.path_parameters[:name],
        content_type: request.get_header("CONTENT_TYPE"), input: request.body, log: ->(text) { logger&.error(text) },
        context: -> { Veneer.config.function_context ? Veneer.config.function_context.call(self) : {} }
      ) { |klass| klass.new(env: request.env, controller: self) }
      veneer_json(status, json)
    end

    private

    def veneer_check_request
      allowed = veneer_csrf? ? veneer_token_ok? : veneer_origin_ok?
      veneer_json(*Veneer::Functions.refusal(403, "forbidden")) unless allowed
    end

    def veneer_csrf?
      respond_to?(:protect_against_forgery?, true) && protect_against_forgery?
    end

    # A csrf host: the Origin, when present, and the CSRF token of the session.
    # valid_authenticity_token?(session, encoded_masked_token) is a private method of
    # ActionController::RequestForgeryProtection, read in
    # actionpack-8.1.4.1/lib/action_controller/metal/request_forgery_protection.rb (the installed
    # version; the gemspec permits actionpack >= 7.1). functions_test.rb fails when its
    # parameters change.
    def veneer_token_ok?
      origin = request.origin
      (origin.nil? || veneer_allowed_origin?(origin)) && valid_authenticity_token?(session, request.x_csrf_token)
    end

    # An origin host (no forgery protection): the Origin must be present, and Veneer-Function: 1.
    def veneer_origin_ok?
      veneer_allowed_origin?(request.origin) && request.get_header("HTTP_VENEER_FUNCTION") == "1"
    end

    def veneer_allowed_origin?(origin)
      !origin.nil? && (origin == request.base_url || Veneer.config.allowed_origins.include?(origin))
    end

    def veneer_json(status, json)
      response.cache_control.replace(no_store: true)
      render body: json, status:, content_type: "application/json"
    end
  end
end
