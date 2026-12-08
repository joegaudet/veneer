# frozen_string_literal: true

require "test_helper"
require "rack"
require_relative "../support/function_fixtures"

# The props-only answer of Veneer::Rack.page: each case of props-answers.json of @veneer-ts/ssr,
# through Rack::Lint and Rack::MockRequest. A Rack host has no CSRF token, so it runs the
# "answers" cases with no csrf.
class RackPropsTest < Minitest::Test
  include Veneer::ResetConfiguration

  FIXTURE = FunctionFixtures.json("props-answers.json")

  PAGE = {
    "status" => 200, "head" => "", "body" => "<main></main>", "headers" => {},
    "state" => { "url" => "/posts/1", "props" => {} }
  }.freeze

  def setup
    @sidecar = FakeSidecar.new
    @sidecar.answer_json(200, PAGE)
    Veneer.configure do |config|
      config.sidecar_url = @sidecar.url
      config.timeout = 0.5
    end
  end

  def teardown
    @sidecar.stop
    super
  end

  FIXTURE.fetch("accept").each_with_index do |entry, index|
    define_method("test_accept_case_#{index}_#{entry["accept"].inspect}") do
      env = entry.key?("accept") ? { "HTTP_ACCEPT" => entry.fetch("accept") } : {}
      response = get("/posts/1", env, props: {})

      if entry.fetch("props")
        assert_equal FIXTURE.fetch("headers"), response.headers.to_h
        assert_equal '{"url":"/posts/1","props":{}}', response.body
        assert_empty @sidecar.requests
      else
        assert_equal "text/html; charset=utf-8", response.headers["content-type"]
        assert_equal "Accept", response.headers["vary"]
        assert_equal 1, @sidecar.requests.size
      end
    end
  end

  FIXTURE.fetch("answers").reject { |entry| entry.fetch("state").key?("csrf") }.each do |entry|
    define_method("test_answer_#{entry.fetch("name")}") do
      state = entry.fetch("state")
      status = entry.fetch("status") == 200 ? nil : entry.fetch("status")
      response = get(state.fetch("url"), { "HTTP_ACCEPT" => FIXTURE.fetch("mediaType") },
                     props: state.fetch("props"), status:)

      assert_equal entry.fetch("status"), response.status
      assert_equal entry.fetch("body").b, response.body.b
      assert_equal FIXTURE.fetch("headers"), response.headers.to_h
      assert_empty @sidecar.requests
    end
  end

  def test_a_head_request_for_the_props_gets_no_body
    response = Rack::MockRequest.new(Rack::Lint.new(app(props: {}))).request(
      "HEAD", "/posts/1", { "HTTP_ACCEPT" => FIXTURE.fetch("mediaType") }
    )

    assert_equal 200, response.status
    assert_equal "", response.body
    assert_empty @sidecar.requests
  end

  def test_the_html_page_adds_accept_to_the_vary_header_of_the_sidecar
    @sidecar.answer_json(200, PAGE.merge("headers" => { "vary" => "Accept-Language" }))

    assert_equal "Accept-Language, Accept", get("/posts/1", {}, props: {}).headers["vary"]
  end

  private

  def app(**options)
    ->(env) { Veneer::Rack.page(env, **options) }
  end

  def get(path, env, **options)
    Rack::MockRequest.new(Rack::Lint.new(app(**options))).get(path, env)
  end
end
