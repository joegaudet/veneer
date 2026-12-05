# frozen_string_literal: true

require "json"
require "net/http"
require "uri"

module Veneer
  # Sends render requests to the render sidecar (packages/ssr/src/sidecar.ts) over HTTP. The
  # client uses the Ruby standard library only, so a host with no Rails can use it too.
  #
  #   client = Veneer::Client.new(sidecar_url: "http://127.0.0.1:4300", timeout: 2)
  #   result = client.render(url: "/posts/1", headers: { "accept-language" => "en" },
  #                          props: { post: { title: "Hello" } })
  #   result.body # => "<main>...</main>"
  #
  # Each call opens a new connection. The client does not use an HTTP proxy, also when the
  # environment sets http_proxy: the sidecar is on a private address.
  class Client
    # The errors of a connection. Each one makes the sidecar unavailable.
    # Net::OpenTimeout, Net::ReadTimeout and Net::WriteTimeout are kinds of Timeout::Error.
    CONNECTION_ERRORS = [
      SystemCallError, SocketError, IOError, Timeout::Error,
      Net::HTTPBadResponse, Net::HTTPHeaderSyntaxError, OpenSSL::SSL::SSLError
    ].freeze

    # The URL of the sidecar, with no "/" at the end.
    attr_reader :sidecar_url

    # The time limit in seconds for each step of a request: to connect, to send and to read.
    attr_reader :timeout

    def initialize(sidecar_url: Veneer.config.sidecar_url, timeout: Veneer.config.timeout)
      @sidecar_url = sidecar_url.to_s.chomp("/")
      @base = URI(@sidecar_url)
      unless @base.is_a?(URI::HTTP) && @base.host
        raise ArgumentError, "sidecar_url must be an http or https URL, for example http://127.0.0.1:4300"
      end

      @timeout = timeout
    end

    # Renders one page. url is the path and the query of the page, for example
    # "/posts/1?tab=comments". headers are the request headers for the app, with names in lower
    # case. props are the data of the page: values that JSON can hold.
    #
    # Returns a Veneer::Result. Raises Veneer::RenderError when the sidecar refuses the request
    # (4xx), and Veneer::Unavailable when the sidecar cannot render it.
    def render(url:, headers: {}, props: {})
      response = send_request(Net::HTTP::Post, "/render", JSON.generate({ url:, headers:, props: }))
      status = response.code.to_i
      case status
      when 200 then Result.from_json(parse(response.body))
      when 400..499
        raise RenderError.new(error_message(response) || "the sidecar answered #{status}", status:)
      else
        message = error_message(response)
        raise Unavailable, ["the sidecar answered #{status}", message].compact.join(": ")
      end
    end

    # True when GET /health of the sidecar answers 200.
    def healthy?
      send_request(Net::HTTP::Get, "/health").code == "200"
    rescue Unavailable
      false
    end

    private

    def send_request(type, path, body = nil)
      uri = URI("#{@sidecar_url}#{path}")
      request = type.new(uri)
      request["accept"] = "application/json"
      if body
        request["content-type"] = "application/json"
        request.body = body
      end
      connection(uri).start { |http| http.request(request) }
    rescue Timeout::Error => error
      raise Unavailable, "#{unavailable} timeout after #{@timeout} seconds (#{error.class})"
    rescue *CONNECTION_ERRORS => error
      raise Unavailable, "#{unavailable} #{error.message} (#{error.class})"
    end

    def unavailable = "the sidecar at #{@sidecar_url} is not available:"

    def connection(uri)
      # The third argument (nil) turns off the proxy of the environment.
      http = Net::HTTP.new(uri.host, uri.port, nil)
      http.use_ssl = uri.scheme == "https"
      http.open_timeout = @timeout
      http.read_timeout = @timeout
      http.write_timeout = @timeout
      http
    end

    def parse(body)
      JSON.parse(String.new(body.to_s, encoding: Encoding::UTF_8))
    rescue JSON::ParserError
      raise Unavailable, "the sidecar sent a body that is not JSON"
    end

    def error_message(response)
      value = JSON.parse(String.new(response.body.to_s, encoding: Encoding::UTF_8))
      value["error"] if value.is_a?(Hash) && value["error"].is_a?(String)
    rescue JSON::ParserError
      nil
    end
  end
end
