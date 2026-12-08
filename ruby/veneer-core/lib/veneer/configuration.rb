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

    # The token of the sidecar: the same value as VENEER_SIDECAR_TOKEN or --token-file of
    # veneer-sidecar. Each request to the sidecar then has the header "Authorization: Bearer
    # TOKEN". The default is ENV["VENEER_TOKEN"]. nil (or an empty ENV["VENEER_TOKEN"]) gives
    # no token. #inspect does not show it.
    attr_accessor :token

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

    # The origins, other than the site, that can call the server functions of
    # Veneer::Rack::Functions, for example ["https://blog.example"]. The site is the scheme and the
    # Host of the request. The default is [].
    attr_accessor :allowed_origins

    # The path of the JS manifest: the file that `veneer manifest <module> --runtime js` writes
    # for the JS functions of the sidecar (veneer-sidecar --functions). A call of one of these
    # functions goes to the sidecar (POST /function), and the manifest of the host has them too.
    # The default is nil: no JS functions.
    attr_accessor :js_functions_manifest

    # The time limit, in seconds, for each step of the request of a JS function to the sidecar:
    # to connect, to send and to read. It is not the render timeout. The default is 12: the time
    # limit of a function in the sidecar (10 s) and a margin.
    attr_accessor :function_timeout

    # The names of the request headers that go to the sidecar, in lower case. No other header
    # goes to the sidecar. The default is ["accept-language"].
    attr_reader :forward_headers

    def initialize
      url = ENV.fetch("VENEER_URL", "")
      @sidecar_url = url.empty? ? DEFAULT_SIDECAR_URL : url
      token = ENV.fetch("VENEER_TOKEN", "")
      @token = token.empty? ? nil : token
      @timeout = 2
      @forward_headers = ["accept-language"]
      @fallback = true
      @assets = {}
      @lang = nil
      @root_id = nil
      @allowed_origins = []
      @js_functions_manifest = nil
      @function_timeout = 12
    end

    def forward_headers=(names)
      @forward_headers = Array(names).map { |name| name.to_s.downcase }
    end

    # The settings, with "[FILTERED]" in place of the token: a log or an error page can show
    # the result of #inspect.
    def inspect
      Veneer.inspect_without_token(self)
    end
  end

  class << self
    # The text of #inspect for an object with the instance variable @token, with "[FILTERED]"
    # in place of the token.
    def inspect_without_token(object)
      variables = object.instance_variables.map do |name|
        value = object.instance_variable_get(name)
        "#{name}=#{name == :@token && value ? "[FILTERED]" : value.inspect}"
      end
      "#<#{object.class.name} #{variables.join(", ")}>"
    end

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
