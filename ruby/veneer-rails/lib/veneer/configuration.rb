# frozen_string_literal: true

module Veneer
  # The settings of the adapter. Change them with Veneer.configure, for example in
  # config/initializers/veneer.rb.
  class Configuration
    # The sidecar URL when VENEER_URL is not set.
    DEFAULT_SIDECAR_URL = "http://127.0.0.1:4300"

    # The URL of the render sidecar. The default is ENV["VENEER_URL"], or http://127.0.0.1:4300.
    attr_accessor :sidecar_url

    # The time limit, in seconds, for each step of a request to the sidecar: to connect, to
    # send and to read. The default is 2.
    attr_accessor :timeout

    # When true, render_veneer renders the page for the browser only if the sidecar is not
    # available. The Ember app then renders the page in the browser from the props. When false,
    # render_veneer raises Veneer::Unavailable. The default is true.
    attr_accessor :fallback

    # The layout of render_veneer. The default is "veneer", the layout of the gem.
    attr_accessor :layout

    # The names of the request headers that go to the sidecar, in lower case. No other header
    # goes to the sidecar. The default is ["accept-language"].
    attr_reader :forward_headers

    def initialize
      url = ENV.fetch("VENEER_URL", "")
      @sidecar_url = url.empty? ? DEFAULT_SIDECAR_URL : url
      @timeout = 2
      @forward_headers = ["accept-language"]
      @fallback = true
      @layout = "veneer"
    end

    def forward_headers=(names)
      @forward_headers = Array(names).map { |name| name.to_s.downcase }
    end
  end

  class << self
    # The configuration of the process.
    def config
      @config ||= Configuration.new
    end

    # Changes the configuration.
    #
    #   Veneer.configure do |config|
    #     config.sidecar_url = "http://127.0.0.1:4300"
    #     config.timeout = 1
    #   end
    def configure
      yield config
      config
    end

    # Sets each setting to its default value again. For tests.
    def reset_configuration!
      @config = Configuration.new
    end
  end
end
