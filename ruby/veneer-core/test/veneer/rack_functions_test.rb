# frozen_string_literal: true

require "test_helper"
require "rack"
require "stringio"
require_relative "../support/function_fixtures"
require_relative "../support/fixture_functions"

# Veneer::Rack::Functions, an origin host: each case of function-calls.json for the hosts "all"
# and "origin", through Rack::Lint and Rack::MockRequest. The status, the body bytes and the two
# headers must be the same as in the fixture.
class RackFunctionsTest < Minitest::Test
  include Veneer::ResetConfiguration

  # The app after the middleware: it answers each request that the middleware does not take.
  NEXT_APP = ->(_env) { [200, { "content-type" => "text/plain" }, ["the app"]] }

  # A Rack env for a request of the fixture. The headers go into the env as the Rack SPEC tells:
  # CONTENT_TYPE, and HTTP_<NAME> for each other header.
  def self.env(request, errors: StringIO.new)
    env = Rack::MockRequest.env_for("http://app.test#{request.fetch("path")}",
                                    method: request.fetch("method"),
                                    input: FunctionFixtures.body(request),
                                    "rack.errors" => errors)
    request.fetch("headers").each do |name, value|
      key = name == "content-type" ? "CONTENT_TYPE" : "HTTP_#{name.upcase.tr("-", "_")}"
      env[key] = value
    end
    env
  end

  def call(env, app: Veneer::Rack::Functions.new(NEXT_APP, FixtureFunctions))
    status, headers, body = Rack::Lint.new(app).call(env)
    text = +""
    body.each { |part| text << part }
    body.close if body.respond_to?(:close)
    [status, headers, text]
  end

  FunctionFixtures.cases("origin").each do |entry|
    define_method("test_#{entry.fetch("name")}") do
      status, headers, body = call(self.class.env(entry.fetch("request")))

      response = entry.fetch("response")
      assert_equal response.fetch("status"), status
      assert_equal response.fetch("body").b, body.b
      assert_equal "application/json", headers["content-type"]
      assert_equal "no-store", headers["cache-control"]
    end
  end

  def request(path: "/_veneer/fn/nothing", body: '{"args":{}}', **headers)
    { "method" => "POST", "path" => path, "body" => body,
      "headers" => { "host" => "app.test", "origin" => "http://app.test",
                     "content-type" => "application/json", "veneer-function" => "1" }.merge(headers) }
  end

  def test_bad_utf8_in_the_body_gives_400
    env = self.class.env(request(body: %({"args":{"x":"\xff"}}).b))

    assert_equal [400, '{"ok":false,"error":{"kind":"invalid"}}'], call(env).values_at(0, 2)
  end

  def test_the_log_has_the_exception_and_the_answer_does_not
    errors = StringIO.new
    status, _headers, body = call(self.class.env(request(path: "/_veneer/fn/fail"), errors:))

    assert_equal 500, status
    refute_includes body, "hunter2"
    assert_includes errors.string, "veneer: the server function fail failed: RuntimeError: secret: the password is hunter2"
  end

  def test_the_log_names_the_bad_fields_of_a_result
    errors = StringIO.new
    call(self.class.env(request(path: "/_veneer/fn/bad-result"), errors:))

    assert_includes errors.string, "the value does not match the result schema: "
  end

  def test_an_origin_of_the_configuration_is_allowed
    Veneer.configure { |config| config.allowed_origins = ["https://blog.example"] }

    status, = call(self.class.env(request("origin" => "https://blog.example")))

    assert_equal 200, status
  end

  def test_the_site_is_the_scheme_and_the_host_of_the_request
    env = self.class.env(request("origin" => "https://app.test"))
    env["rack.url_scheme"] = "https"

    assert_equal 200, call(env).first
  end

  def test_a_request_that_is_not_a_post_goes_to_the_app
    env = self.class.env(request.merge("method" => "GET", "body" => ""))

    assert_equal [200, "the app"], call(env).values_at(0, 2)
  end

  def test_a_path_outside_the_prefix_goes_to_the_app
    assert_equal [200, "the app"], call(self.class.env(request(path: "/posts"))).values_at(0, 2)
  end

  def test_the_prefix_can_change
    app = Veneer::Rack::Functions.new(NEXT_APP, FixtureFunctions, path: "/rpc/")

    assert_equal 200, call(self.class.env(request(path: "/rpc/nothing")), app:).first
    assert_equal "the app", call(self.class.env(request), app:).last
  end

  # A function reads the Rack env, and can call a method of its class.
  class EnvFunctions < Veneer::Functions
    function :who_am_i do
      returns :string
      run { user_name }
    end

    def user_name = env.fetch("HTTP_X_USER")
  end

  def test_a_function_reads_the_rack_env
    app = Veneer::Rack::Functions.new(NEXT_APP, EnvFunctions)
    env = self.class.env(request(path: "/_veneer/fn/who-am-i", "x-user" => "ann"))

    assert_equal [200, '{"ok":true,"value":"ann","refresh":false}'], call(env, app:).values_at(0, 2)
  end

  def test_two_classes_with_the_same_function_name_are_refused
    other = Class.new(Veneer::Functions) { function(:nothing) { run { nil } } }

    error = assert_raises(ArgumentError) { Veneer::Rack::Functions.new(NEXT_APP, FixtureFunctions, other) }

    assert_equal "two server functions have the name nothing", error.message
  end
end
