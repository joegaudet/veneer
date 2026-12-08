# frozen_string_literal: true

require "test_helper"
require "rack"
require_relative "../support/rails_app"

# The props-only answer of render_veneer: each case of props-answers.json of @veneer-ts/ssr,
# through the full Rails app (Rack::MockRequest on Rails.application). PropsController in
# rails_app.rb gives the props, the status and the CSRF token of each "answers" case.
class PropsTest < Minitest::Test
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

  # Rails adds the charset to the content type: "application/json; charset=utf-8". The
  # function answers of functions_test.rb have the same content type.
  def assert_props_headers(headers)
    assert_match %r{\Aapplication/json(;|\z)}, headers["content-type"]
    assert_equal "no-store", headers["cache-control"]
    assert_includes vary(headers), "Accept"
  end

  # The names of the Vary header. Rails adds "Accept, X-Requested-With" to each answer of an
  # action when the format comes from the Accept header (_set_vary_header in
  # actionpack-8.1.4.1/lib/action_controller/metal/rendering.rb), so the header is not only
  # "Accept".
  def vary(headers)
    headers["vary"].to_s.split(",").map(&:strip)
  end

  FIXTURE.fetch("accept").each_with_index do |entry, index|
    define_method("test_accept_case_#{index}_#{entry["accept"].inspect}") do
      env = entry.key?("accept") ? { "HTTP_ACCEPT" => entry.fetch("accept") } : {}
      response = Rack::MockRequest.new(Rails.application).get("http://app.test/posts/1", env)

      if entry.fetch("props")
        assert_equal 200, response.status
        assert_props_headers(response.headers)
        assert_equal '{"url":"/posts/1","props":{"post":{"title":"From Rails","tags":["a","b"]}}}', response.body
        assert_empty @sidecar.requests
      else
        assert_equal 200, response.status
        assert_match %r{\Atext/html(;|\z)}, response.headers["content-type"]
        assert_includes vary(response.headers), "Accept"
        assert_equal 1, @sidecar.requests.size
      end
    end
  end

  FIXTURE.fetch("answers").each_with_index do |entry, index|
    define_method("test_answer_#{entry.fetch("name")}") do
      response = Rack::MockRequest.new(Rails.application).get(
        "http://app.test#{entry.fetch("state").fetch("url")}",
        { "HTTP_ACCEPT" => FIXTURE.fetch("mediaType"), "HTTP_X_PROPS_CASE" => index.to_s }
      )

      assert_equal entry.fetch("status"), response.status
      assert_equal entry.fetch("body").b, response.body.b
      assert_props_headers(response.headers)
      assert_empty @sidecar.requests
    end
  end

  def test_the_html_page_adds_accept_to_the_vary_header_of_the_sidecar
    @sidecar.answer_json(200, PAGE.merge("headers" => { "vary" => "Accept-Language" }))

    response = Rack::MockRequest.new(Rails.application).get("http://app.test/posts/1")

    assert_equal ["Accept-Language", "Accept"], vary(response.headers).first(2)
  end
end
