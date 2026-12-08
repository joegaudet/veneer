# frozen_string_literal: true

require "action_dispatch"
require "veneer"

module Veneer
  # The route helper veneer_functions, in config/routes.rb:
  #
  #   Rails.application.routes.draw do
  #     veneer_functions CommentFunctions, PostFunctions
  #   end
  #
  # It adds the route POST /_veneer/fn/:name (path: changes the prefix) to
  # Veneer::FunctionsController, which inherits from the ApplicationController of the app. Call
  # it one time, with each class.
  module FunctionsRoutes
    def veneer_functions(*classes, path: "/_veneer/fn")
      Veneer::Functions.table(classes)
      post "#{path}/:name", to: FunctionsEndpoint, as: nil, format: false, constraints: { name: %r{[^/]+} },
                            defaults: { veneer_functions: classes.map(&:name).join(",") }
    end

    # The classes of each veneer_functions route of routes (an ActionDispatch::Routing::RouteSet).
    # The rake task veneer:functions uses them.
    def self.classes(routes)
      names = routes.routes.filter_map { |route| route.defaults[:veneer_functions] }
      names.flat_map { |list| list.split(",") }.uniq.map(&:constantize)
    end
  end

  # The Rack endpoint of the route. It finds the controller and the classes for each request, so
  # a reload in development gets the new code.
  module FunctionsEndpoint
    # Rails reads the body as params only when request_parameters is not set: an empty Hash keeps
    # the parameter parser (and the log of the params) from reading the body. The controller reads
    # the body with the size limit.
    # (ActionDispatch::Request#POST: https://github.com/rails/rails/blob/v8.1.1/actionpack/lib/action_dispatch/http/request.rb)
    def self.call(env)
      env["action_dispatch.request.request_parameters"] = {}
      Veneer::FunctionsController.action(:answer).call(env)
    end
  end
end

ActionDispatch::Routing::Mapper.include(Veneer::FunctionsRoutes)
