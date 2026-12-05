# frozen_string_literal: true

ENV["RAILS_ENV"] ||= "test"

require "logger"
require "stringio"
require "rails"
require "action_controller/railtie"
require "veneer-rails"

# A small Rails app for the tests of Veneer::Rendering. Its views are in test/support/rails_app.
module VeneerTestApp
  LOG = StringIO.new

  class Application < Rails::Application
    config.root = File.expand_path("rails_app", __dir__)
    config.eager_load = false
    config.logger = Logger.new(LOG)
    config.secret_key_base = "veneer-test-#{"0" * 52}"
    config.hosts.clear
    config.consider_all_requests_local = true
    config.action_dispatch.show_exceptions = :none
    config.active_support.deprecation = :raise

    routes.append do
      get "/posts/:id", to: "posts#show"
      get "/presented", to: "posts#presented"
      get "/invalid", to: "posts#invalid"
      get "/form", to: "posts#form"
      get "/custom", to: "posts#custom"
      get "/bare", to: "posts#bare"
    end
  end
end

VeneerTestApp::Application.initialize!

# An object that a serializer gem gives: Rails converts it with #as_json.
class PostPresenter
  def initialize(title) = @title = title

  def as_json(*) = { "title" => @title, "presented" => true }
end

class PostsController < ActionController::Base
  include Veneer::Rendering

  def show
    render_veneer(props: { post: { title: "From Rails", tags: ["a", "b"] } })
  end

  def presented
    render_veneer(props: { post: PostPresenter.new("Shown") })
  end

  def invalid
    render_veneer(props: [1, 2])
  end

  def form
    render_veneer(props: { errors: ["title is empty"] }, status: 422)
  end

  def custom
    render_veneer(props: { n: 1 }, layout: "custom")
  end

  def bare
    render_veneer(layout: false)
  end
end
