# frozen_string_literal: true

require "test_helper"
require "json"
require "opentelemetry"

# The client sends the trace context of the host to the sidecar. The shared cases of
# @veneer-ts/ssr are the reference: each host adapter sends the same headers.
class TraceContextTest < Minitest::Test
  include Veneer::ResetConfiguration

  # VENEER_ROOT sets the root of the monorepo.
  SHARED_FIXTURE = File.join(ENV.fetch("VENEER_ROOT") { File.expand_path("../../../..", __dir__) },
                             "packages/ssr/tests/fixtures/trace-context.json")
  CASES = JSON.parse(File.read(SHARED_FIXTURE, encoding: Encoding::UTF_8)).freeze
  TOKEN = "a-token-of-the-sidecar-0123456789abcdef"
  RESULT = {
    "status" => 200, "head" => "", "body" => "", "headers" => {},
    "state" => { "url" => "/a", "props" => {} }
  }.freeze

  def setup
    @sidecar = FakeSidecar.new
    @client = Veneer::Client.new(sidecar_url: @sidecar.url, timeout: 0.5, token: TOKEN)
    @propagation = OpenTelemetry.propagation
    # The SDK sets this propagator. The API alone has a propagator that does nothing.
    OpenTelemetry.propagation = OpenTelemetry::Trace::Propagation::TraceContext.text_map_propagator
  end

  def teardown
    OpenTelemetry.propagation = @propagation
    @sidecar.stop
    super
  end

  def test_the_fixture_has_cases
    assert_operator CASES.length, :>=, 4
  end

  CASES.each do |entry|
    define_method("test_render_island_and_function_send_the_headers_of_#{entry.fetch("name").tr(" ", "_")}") do
      with_span(entry["span"]) do
        @sidecar.answer_json(200, RESULT)
        @client.render(url: "/a")
        @sidecar.answer_json(200, { "status" => 200, "html" => "<p></p>" })
        @client.island(name: "Card")
        @client.function('{"name":"a","args":{},"context":{}}')
      end

      requests = @sidecar.requests
      assert_equal %w[/render /island /function], requests.map(&:path)
      requests.each do |request|
        assert_equal entry.fetch("headers"), request.headers.slice(*Veneer::TraceContext::HEADERS), request.path
        assert_equal "Bearer #{TOKEN}", request.headers["authorization"]
      end
    end
  end

  def test_no_header_with_the_default_propagator_of_the_api
    OpenTelemetry.propagation = @propagation
    @sidecar.answer_json(200, RESULT)

    with_span(CASES.first.fetch("span")) { @client.render(url: "/a") }

    assert_empty @sidecar.requests.last.headers.slice(*Veneer::TraceContext::HEADERS)
  end

  def test_only_the_trace_headers_of_the_propagator_go_to_the_sidecar
    OpenTelemetry.propagation = Class.new do
      def inject(carrier, **)
        carrier["traceparent"] = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01"
        carrier["authorization"] = "Bearer other"
        carrier["baggage"] = "a=b"
      end
    end.new
    @sidecar.answer_json(200, RESULT)

    @client.render(url: "/a")

    headers = @sidecar.requests.last.headers
    assert_equal "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01", headers["traceparent"]
    assert_equal "Bearer #{TOKEN}", headers["authorization"]
    refute headers.key?("baggage")
  end

  # A new Ruby process: this process has loaded OpenTelemetry.
  def test_no_header_and_no_error_when_the_app_has_not_loaded_opentelemetry
    script = 'require "veneer"; print [defined?(OpenTelemetry), Veneer::TraceContext.headers].inspect'
    lib = File.expand_path("../../lib", __dir__)
    output = IO.popen([RbConfig.ruby, "-I", lib, "-e", script], err: %i[child out], &:read)

    assert_equal "[nil, {}]", output
  end

  def test_health_has_no_trace_header
    with_span(CASES.first.fetch("span")) { @client.healthy? }

    assert_empty @sidecar.requests.last.headers.slice(*Veneer::TraceContext::HEADERS)
  end

  private

  # Runs the block with the span of the case as the active span.
  def with_span(span, &block)
    return yield if span.nil?

    flags = span.fetch("sampled") ? OpenTelemetry::Trace::TraceFlags::SAMPLED : OpenTelemetry::Trace::TraceFlags::DEFAULT
    context = OpenTelemetry::Trace::SpanContext.new(
      trace_id: [span.fetch("traceId")].pack("H*"), span_id: [span.fetch("spanId")].pack("H*"),
      trace_flags: flags, tracestate: OpenTelemetry::Trace::Tracestate.from_string(span.fetch("tracestate"))
    )
    OpenTelemetry::Trace.with_span(OpenTelemetry::Trace.non_recording_span(context), &block)
  end
end
