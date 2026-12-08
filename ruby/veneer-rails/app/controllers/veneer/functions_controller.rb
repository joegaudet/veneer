# frozen_string_literal: true

module Veneer
  # The controller of the route of veneer_functions: POST /_veneer/fn/:name. It inherits from the
  # ApplicationController of the app, so its filters and methods (for example current_user) apply
  # to each call. A function calls a method of the controller as a method of its own.
  #
  # The checks, in order: the Origin header, when present, must be the site (request.base_url) or
  # an origin of Veneer.config.allowed_origins (403). The CSRF token of the session must be in the
  # X-CSRF-Token header, when the app has forgery protection (403). This check runs before the
  # filters of the app. Then the checks of Veneer::Functions.answer.
  #
  # The controller checks the token itself, from the header only: the check of Rails reads the
  # params, and the params would read the body before the size check. (A filter of the app that
  # reads params gets an empty Hash.)
  class FunctionsController < ::ApplicationController
    # An ActionController::API app has no forgery protection: each call then gets 403.
    skip_forgery_protection if respond_to?(:skip_forgery_protection)
    wrap_parameters false if respond_to?(:wrap_parameters)
    prepend_before_action :veneer_check_request

    def answer
      classes = request.path_parameters.fetch(:veneer_functions).split(",").map(&:constantize)
      status, json = Veneer::Functions.answer(
        Veneer::Functions.table(classes), name: request.path_parameters[:name],
        content_type: request.get_header("CONTENT_TYPE"), input: request.body, log: ->(text) { logger&.error(text) }
      ) { |klass| klass.new(env: request.env, controller: self) }
      veneer_json(status, json)
    end

    private

    def veneer_check_request
      origin = request.origin
      origin_ok = origin.nil? || origin == request.base_url || Veneer.config.allowed_origins.include?(origin)
      token_ok = respond_to?(:protect_against_forgery?, true) &&
                 (!protect_against_forgery? || valid_authenticity_token?(session, request.x_csrf_token))
      veneer_json(*Veneer::Functions.refusal(403, "forbidden")) unless origin_ok && token_ok
    end

    def veneer_json(status, json)
      response.cache_control.replace(no_store: true)
      render body: json, status:, content_type: "application/json"
    end
  end
end
