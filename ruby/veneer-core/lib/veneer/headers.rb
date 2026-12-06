# frozen_string_literal: true

require_relative "configuration"

module Veneer
  # The form of a header name that has a key in the Rack env. A name with another character (for
  # example "_") has no key: Rack writes "-" and "_" as "_", so the two names are the same key.
  HEADER_NAME = /\A[A-Za-z0-9-]+\z/
  private_constant :HEADER_NAME

  # The headers of the request that go to the sidecar: the headers of
  # Veneer.config.forward_headers that the request has, with names in lower case. No other header
  # goes to the sidecar.
  #
  # request is one of these:
  # - a Rack env (a Hash), for example the env of a Rack app;
  # - a request object with #env, for example Rack::Request, ActionDispatch::Request (Rails) or
  #   Sinatra::Request;
  # - nil: no headers.
  #
  # The key of a header in the Rack env is "HTTP_" and the name in upper case, with "_" for "-".
  # content-type and content-length have no "HTTP_" (see "The Environment" in the Rack SPEC:
  # https://github.com/rack/rack/blob/main/SPEC.rdoc). A name is always a request header: the
  # name "remote-addr" reads HTTP_REMOTE_ADDR, not the CGI variable REMOTE_ADDR.
  def self.forwarded_headers(request)
    return {} if request.nil?

    env = rack_env(request)
    config.forward_headers.each_with_object({}) do |name, headers|
      key = rack_header_key(name)
      value = key && env[key]
      headers[name] = value unless value.nil?
    end
  end

  # The Rack env of a request: the Hash itself, or request.env.
  def self.rack_env(request)
    return request if request.is_a?(Hash)
    return request.env if request.respond_to?(:env) && request.env.is_a?(Hash)

    raise ArgumentError,
          "Veneer.forwarded_headers needs a Rack env (a Hash) or a request with #env. " \
          "The value is a #{request.class}."
  end
  private_class_method :rack_env

  # The key of a request header in the Rack env, or nil for a name that is not a header name.
  def self.rack_header_key(name)
    return nil unless HEADER_NAME.match?(name)

    key = name.upcase.tr("-", "_")
    %w[CONTENT_TYPE CONTENT_LENGTH].include?(key) ? key : "HTTP_#{key}"
  end
  private_class_method :rack_header_key
end
