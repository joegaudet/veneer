# frozen_string_literal: true

module Veneer
  # The settings of the adapters. Change them with Veneer.configure: in a Rails app in
  # config/initializers/veneer.rb, in a Rack app before the app starts (for example in config.ru).
  # An adapter can add a setting, for example veneer-rails adds layout.
  class Configuration
    # The sidecar URL when VENEER_URL is not set.
    DEFAULT_SIDECAR_URL = "http://127.0.0.1:4300"

    # The URL of the render sidecar. The default is ENV["VENEER_URL"], or http://127.0.0.1:4300.
    attr_accessor :sidecar_url

    # The time limit, in seconds, for each step of a request to the sidecar: to connect, to
    # send and to read. The default is 2.
    attr_accessor :timeout

    # When true, an adapter renders the page for the browser only if the sidecar is not
    # available. The Ember app then renders the page in the browser from the props. When false,
    # the adapter raises Veneer::Unavailable. The default is true.
    attr_accessor :fallback

    # The script and style tags of the Ember app in the document of Veneer.page_html, as in
    # pageHtml() of @veneer-ts/ssr. A Hash with these keys, each one optional:
    #
    # - styles: the URLs of the style sheets: <link rel="stylesheet" href="URL">.
    # - scripts: the URLs of the module scripts: <script type="module" src="URL"></script>.
    # - head: more HTML for the end of the <head>, as it is.
    # - body: more HTML for the end of the <body>, after the state tag, as it is.
    #
    # For example { scripts: ["/assets/app.js"] }. The default is {}. Veneer::Rack uses it. (Rails
    # does not use it: the layout of veneer-rails writes the partial veneer/_assets.)
    attr_accessor :assets

    # The lang attribute of <html> in the document of Veneer.page_html, for example "en". The
    # default is nil: <html> has no lang.
    attr_accessor :lang

    # The id of a <div> around the body HTML in the document of Veneer.page_html. The default is
    # nil: the body HTML goes directly in <body>, as in the layout of veneer-rails.
    attr_accessor :root_id

    # The names of the request headers that go to the sidecar, in lower case. No other header
    # goes to the sidecar. The default is ["accept-language"].
    attr_reader :forward_headers

    def initialize
      url = ENV.fetch("VENEER_URL", "")
      @sidecar_url = url.empty? ? DEFAULT_SIDECAR_URL : url
      @timeout = 2
      @forward_headers = ["accept-language"]
      @fallback = true
      @assets = {}
      @lang = nil
      @root_id = nil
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
