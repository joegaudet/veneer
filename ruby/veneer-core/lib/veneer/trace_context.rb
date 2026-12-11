# frozen_string_literal: true

module Veneer
  # The trace context of the request to the sidecar: the W3C headers "traceparent" and
  # "tracestate" (https://www.w3.org/TR/trace-context/) of the active OpenTelemetry context.
  # The span of the sidecar is then a child of the span of the host.
  #
  # The gem has no dependency on OpenTelemetry. It uses the API gem (opentelemetry-api) only when
  # the app has loaded it: OpenTelemetry.propagation.inject, as
  # https://opentelemetry.io/docs/languages/ruby/propagation/ tells. With no OpenTelemetry, or
  # with no SDK and no propagator, there is no header.
  module TraceContext
    HEADERS = %w[traceparent tracestate].freeze

    # The trace headers of the active context: {} or a Hash with "traceparent" and, when the
    # trace has a state, "tracestate". No other header of the propagator goes to the sidecar.
    def self.headers
      return {} unless defined?(::OpenTelemetry) && ::OpenTelemetry.respond_to?(:propagation)

      carrier = {}
      ::OpenTelemetry.propagation.inject(carrier)
      carrier.slice(*HEADERS).select { |_name, value| value.is_a?(String) && !value.empty? }
    end
  end
end
