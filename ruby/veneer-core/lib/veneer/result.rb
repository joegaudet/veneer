# frozen_string_literal: true

module Veneer
  # The rendered page: the RenderResult of the render contract (packages/ssr/src/contract.ts).
  #
  # - status: the HTTP status of the page, for example 404 when no route of the app matches.
  # - head: the HTML for the <head>: the title and the meta tags.
  # - body: the HTML of the app, for the <body>.
  # - headers: the headers to add to the response. Each name is in lower case.
  # - state: the state for the browser, { "url" => ..., "props" => ... }. Veneer.state_tag
  #   writes it into the page.
  Result = Data.define(:status, :head, :body, :headers, :state) do
    # Makes a Result from the parsed JSON of the sidecar. Raises Veneer::Unavailable with the
    # name of the first field that does not keep the contract.
    def self.from_json(value)
      invalid = lambda do |field|
        raise Unavailable, "the sidecar sent a result that does not keep the contract: #{field}"
      end
      invalid.call("result") unless value.is_a?(Hash)

      status, head, body, headers, state = value.values_at("status", "head", "body", "headers", "state")
      invalid.call("status") unless status.is_a?(Integer)
      invalid.call("head") unless head.is_a?(String)
      invalid.call("body") unless body.is_a?(String)
      invalid.call("headers") unless headers.is_a?(Hash) && headers.values.all?(String)
      invalid.call("state") unless state.is_a?(Hash) && state["url"].is_a?(String) &&
                                   state["props"].is_a?(Hash)

      new(status:, head:, body:, headers: headers.transform_keys(&:downcase), state:)
    end

    # The result of the fallback: the page for the browser when the sidecar is not available.
    # Status 200, no head HTML, no body HTML and no headers. The state has the URL and the
    # props, so the Ember app renders the page in the browser from the props.
    def self.fallback(url:, props:)
      new(status: 200, head: "", body: "", headers: {}, state: { "url" => url, "props" => props })
    end

    # True when the app redirected: a 3xx status with a location header. The renderer sends 302.
    def redirect?
      (300..399).cover?(status) && !location.nil?
    end

    # The location of a redirect: a path on the site, for example "/posts/2".
    def location
      headers["location"]
    end
  end
end
