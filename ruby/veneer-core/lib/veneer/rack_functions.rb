# frozen_string_literal: true

require_relative "configuration"
require_relative "functions"

module Veneer
  module Rack
    # A Rack middleware that serves the server functions of the classes at
    # POST /_veneer/fn/<name>, for a plain Rack app, Sinatra, Roda or Hanami:
    #
    #   # config.ru
    #   require "veneer"
    #   require_relative "functions/comment_functions"
    #
    #   Veneer.configure { |config| config.allowed_origins = ["https://blog.example"] }
    #
    #   use Veneer::Rack::Functions, CommentFunctions   # POST /_veneer/fn/<name>
    #   run App
    #
    # The checks, in order: the Origin header must be there, and must be the site (the scheme
    # and the Host of the request) or an origin of Veneer.config.allowed_origins (403). The header
    # Veneer-Function: 1 must be there (403). Then the checks of Veneer::Functions.answer. Each
    # answer is JSON, with Cache-Control: no-store. A request that is not a POST under the path
    # goes to the app. A function gets the Rack env as env.
    #
    # When a function raises, the message and the backtrace go to env["rack.logger"] (error),
    # or else to env["rack.errors"]. The answer does not contain them.
    class Functions
      # The path prefix of the functions. Change it with path:.
      PATH = "/_veneer/fn/"

      def initialize(app, *classes, path: PATH)
        @app = app
        @table = Veneer::Functions.table(classes)
        @path = path
      end

      def call(env)
        path = env["PATH_INFO"].to_s
        return @app.call(env) unless env["REQUEST_METHOD"] == "POST" && path.start_with?(@path)

        status, json = if allowed_origin?(env) && env["HTTP_VENEER_FUNCTION"] == "1"
                         answer(env, path.delete_prefix(@path))
                       else
                         Veneer::Functions.refusal(403, "forbidden")
                       end
        [status, Veneer::Functions::HEADERS.dup, [json]]
      end

      private

      def answer(env, name)
        Veneer::Functions.answer(@table, name:, content_type: env["CONTENT_TYPE"], input: env["rack.input"],
                                         log: ->(text) { log(env, text) }) { |klass| klass.new(env:) }
      end

      # True when the Origin header is the site or an origin of the configuration. A request with
      # no Origin header is refused.
      def allowed_origin?(env)
        origin = env["HTTP_ORIGIN"]
        return false if origin.nil?

        site = env["HTTP_HOST"] && "#{env["rack.url_scheme"]}://#{env["HTTP_HOST"]}"
        origin == site || Veneer.config.allowed_origins.include?(origin)
      end

      def log(env, text)
        logger = env["rack.logger"]
        logger.respond_to?(:error) ? logger.error(text) : env["rack.errors"]&.puts(text)
      end
    end
  end
end
