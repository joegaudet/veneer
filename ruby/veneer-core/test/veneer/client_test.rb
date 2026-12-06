# frozen_string_literal: true

require "test_helper"

class ClientTest < Minitest::Test
  include Veneer::ResetConfiguration

  RESULT = {
    "status" => 200,
    "head" => "<title>Post 1</title>",
    "body" => "<main><h1>Post 1</h1></main>",
    "headers" => {},
    "state" => { "url" => "/posts/1", "props" => { "post" => { "title" => "Post 1" } } }
  }.freeze

  def setup
    @sidecar = FakeSidecar.new
    @client = Veneer::Client.new(sidecar_url: @sidecar.url, timeout: 0.5)
  end

  def teardown
    @sidecar.stop
    super
  end

  def test_posts_the_render_request_as_json
    @sidecar.answer_json(200, RESULT)

    @client.render(
      url: "/posts/1?tab=comments",
      headers: { "accept-language" => "fr" },
      props: { post: { title: "Post 1", tags: ["a"] } }
    )

    request = @sidecar.requests.last
    assert_equal "POST", request.method
    assert_equal "/render", request.path
    assert_equal "application/json", request.headers["content-type"]
    assert_equal(
      {
        "url" => "/posts/1?tab=comments",
        "headers" => { "accept-language" => "fr" },
        "props" => { "post" => { "title" => "Post 1", "tags" => ["a"] } }
      },
      request.json
    )
  end

  def test_headers_and_props_are_empty_by_default
    @sidecar.answer_json(200, RESULT)

    @client.render(url: "/")

    assert_equal({ "url" => "/", "headers" => {}, "props" => {} }, @sidecar.requests.last.json)
  end

  def test_returns_the_result_of_the_sidecar
    @sidecar.answer_json(200, RESULT.merge("headers" => { "x-rendered-by" => "veneer" }))

    result = @client.render(url: "/posts/1")

    assert_instance_of Veneer::Result, result
    assert_equal 200, result.status
    assert_equal "<title>Post 1</title>", result.head
    assert_equal "<main><h1>Post 1</h1></main>", result.body
    assert_equal({ "x-rendered-by" => "veneer" }, result.headers)
    assert_equal({ "url" => "/posts/1", "props" => { "post" => { "title" => "Post 1" } } }, result.state)
    refute_predicate result, :redirect?
    assert_nil result.location
  end

  def test_returns_a_redirect
    @sidecar.answer_json(
      200,
      RESULT.merge("status" => 302, "body" => "", "headers" => { "location" => "/posts/2" })
    )

    result = @client.render(url: "/posts/old")

    assert_equal 302, result.status
    assert_predicate result, :redirect?
    assert_equal "/posts/2", result.location
  end

  def test_keeps_the_status_of_the_page
    @sidecar.answer_json(200, RESULT.merge("status" => 404, "head" => "", "body" => ""))

    result = @client.render(url: "/nothing")

    assert_equal 404, result.status
    refute_predicate result, :redirect?
  end

  def test_raises_a_render_error_with_the_message_of_the_sidecar_on_400
    message = 'url must be a path on this site, for example "/posts/1"'
    @sidecar.answer_json(400, { "error" => message })

    error = assert_raises(Veneer::RenderError) { @client.render(url: "//example.com/") }

    assert_equal message, error.message
    assert_equal 400, error.status
  end

  def test_raises_a_render_error_on_413
    @sidecar.answer_json(413, { "error" => "the body is too large" })

    error = assert_raises(Veneer::RenderError) { @client.render(url: "/") }

    assert_equal "the body is too large", error.message
    assert_equal 413, error.status
  end

  def test_a_render_error_without_a_json_body_names_the_status
    @sidecar.answer { [404, { "content-type" => "text/plain" }, "no"] }

    error = assert_raises(Veneer::RenderError) { @client.render(url: "/") }

    assert_equal "the sidecar answered 404", error.message
  end

  def test_raises_unavailable_on_500
    @sidecar.answer_json(500, { "error" => "the render failed" })

    error = assert_raises(Veneer::Unavailable) { @client.render(url: "/") }

    assert_equal "the sidecar answered 500: the render failed", error.message
  end

  def test_raises_unavailable_when_the_connection_is_refused
    url = "http://127.0.0.1:#{closed_port}"
    client = Veneer::Client.new(sidecar_url: url, timeout: 0.5)

    error = assert_raises(Veneer::Unavailable) { client.render(url: "/") }

    assert_includes error.message, url
  end

  def test_raises_unavailable_on_a_timeout
    @sidecar.answer do
      sleep 2
      [200, {}, JSON.generate(RESULT)]
    end
    client = Veneer::Client.new(sidecar_url: @sidecar.url, timeout: 0.2)

    started = Process.clock_gettime(Process::CLOCK_MONOTONIC)
    error = assert_raises(Veneer::Unavailable) { client.render(url: "/") }
    seconds = Process.clock_gettime(Process::CLOCK_MONOTONIC) - started

    assert_operator seconds, :<, 1.5
    assert_includes error.message, "timeout"
  end

  def test_raises_unavailable_when_the_body_is_not_json
    @sidecar.answer { [200, { "content-type" => "text/html" }, "<html></html>"] }

    error = assert_raises(Veneer::Unavailable) { @client.render(url: "/") }

    assert_equal "the sidecar sent a body that is not JSON", error.message
  end

  def test_raises_unavailable_when_the_result_does_not_keep_the_contract
    @sidecar.answer_json(200, RESULT.merge("status" => "200"))

    error = assert_raises(Veneer::Unavailable) { @client.render(url: "/") }

    assert_equal "the sidecar sent a result that does not keep the contract: status", error.message
  end

  def test_unavailable_and_render_error_are_veneer_errors
    assert_operator Veneer::Unavailable, :<, Veneer::Error
    assert_operator Veneer::RenderError, :<, Veneer::Error
    assert_operator Veneer::Error, :<, StandardError
  end

  def test_the_sidecar_url_can_have_a_path_and_a_trailing_slash
    @sidecar.answer_json(200, RESULT)
    client = Veneer::Client.new(sidecar_url: "#{@sidecar.url}/veneer/", timeout: 0.5)

    client.render(url: "/")

    assert_equal "/veneer/render", @sidecar.requests.last.path
  end

  def test_the_defaults_come_from_the_configuration
    @sidecar.answer_json(200, RESULT)
    Veneer.configure { |config| config.sidecar_url = @sidecar.url }

    Veneer::Client.new.render(url: "/")

    assert_equal 1, @sidecar.requests.size
  end

  def test_refuses_a_sidecar_url_that_is_not_http
    assert_raises(ArgumentError) { Veneer::Client.new(sidecar_url: "unix:///tmp/veneer.sock") }
  end

  def test_does_not_use_the_proxy_of_the_environment
    @sidecar.answer_json(200, RESULT)
    saved = ENV.fetch("http_proxy", nil)
    ENV["http_proxy"] = @sidecar.url
    client = Veneer::Client.new(sidecar_url: "http://veneer-sidecar.invalid:4300", timeout: 0.5)

    assert_raises(Veneer::Unavailable) { client.render(url: "/") }
    assert_empty @sidecar.requests
  ensure
    ENV["http_proxy"] = saved
  end

  def test_healthy_when_health_answers_200
    @sidecar.answer { |request| [request.path == "/health" ? 200 : 404, {}, "ok"] }

    assert_predicate @client, :healthy?
    assert_equal "GET", @sidecar.requests.last.method
    assert_equal "/health", @sidecar.requests.last.path
  end

  def test_not_healthy_on_500
    @sidecar.answer { [500, {}, "no"] }

    refute_predicate @client, :healthy?
  end

  def test_not_healthy_when_the_connection_is_refused
    client = Veneer::Client.new(sidecar_url: "http://127.0.0.1:#{closed_port}", timeout: 0.5)

    refute_predicate client, :healthy?
  end

  ISLAND_HTML = '<div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>' \
                '{"post":{"title":"Post 1"}}</script><div data-veneer-root><article>Post 1</article></div></div>'

  def test_island_posts_the_island_request_as_json
    @sidecar.answer_json(200, { "status" => 200, "html" => ISLAND_HTML })

    @client.island(name: "PostCard", props: { post: { title: "Post 1" } }, headers: { "accept-language" => "fr" })

    request = @sidecar.requests.last
    assert_equal "POST", request.method
    assert_equal "/island", request.path
    assert_equal "application/json", request.headers["content-type"]
    assert_equal(
      { "name" => "PostCard", "props" => { "post" => { "title" => "Post 1" } }, "headers" => { "accept-language" => "fr" } },
      request.json
    )
  end

  def test_island_props_and_headers_are_empty_by_default
    @sidecar.answer_json(200, { "status" => 200, "html" => ISLAND_HTML })

    @client.island(name: "PostCard")

    assert_equal({ "name" => "PostCard", "props" => {}, "headers" => {} }, @sidecar.requests.last.json)
  end

  def test_island_returns_the_markup_of_the_sidecar
    @sidecar.answer_json(200, { "status" => 200, "html" => ISLAND_HTML })

    assert_equal ISLAND_HTML, @client.island(name: "PostCard", props: { post: { title: "Post 1" } })
  end

  def test_island_raises_a_render_error_on_400
    @sidecar.answer_json(400, { "error" => "props must be an object" })

    error = assert_raises(Veneer::RenderError) { @client.island(name: "PostCard") }

    assert_equal "props must be an object", error.message
    assert_equal 400, error.status
  end

  def test_island_raises_a_render_error_for_an_unknown_island
    @sidecar.answer_json(404, { "error" => "no island Nope" })

    error = assert_raises(Veneer::RenderError) { @client.island(name: "Nope") }

    assert_equal "no island Nope", error.message
    assert_equal 404, error.status
  end

  def test_island_raises_unavailable_on_500
    @sidecar.answer_json(500, { "error" => "the render failed" })

    error = assert_raises(Veneer::Unavailable) { @client.island(name: "PostCard") }

    assert_equal "the sidecar answered 500: the render failed", error.message
  end

  def test_island_raises_unavailable_on_503_with_no_json
    @sidecar.answer { [503, { "content-type" => "text/plain" }, "busy"] }

    error = assert_raises(Veneer::Unavailable) { @client.island(name: "PostCard") }

    assert_equal "the sidecar answered 503", error.message
  end

  def test_island_raises_unavailable_when_the_connection_is_refused
    url = "http://127.0.0.1:#{closed_port}"
    client = Veneer::Client.new(sidecar_url: url, timeout: 0.5)

    error = assert_raises(Veneer::Unavailable) { client.island(name: "PostCard") }

    assert_includes error.message, url
  end

  def test_island_raises_unavailable_on_a_timeout
    @sidecar.answer do
      sleep 2
      [200, {}, JSON.generate({ "status" => 200, "html" => ISLAND_HTML })]
    end
    client = Veneer::Client.new(sidecar_url: @sidecar.url, timeout: 0.2)

    started = Process.clock_gettime(Process::CLOCK_MONOTONIC)
    error = assert_raises(Veneer::Unavailable) { client.island(name: "PostCard") }
    seconds = Process.clock_gettime(Process::CLOCK_MONOTONIC) - started

    assert_operator seconds, :<, 1.5
    assert_includes error.message, "timeout"
  end

  def test_island_raises_unavailable_when_the_body_is_not_json
    @sidecar.answer { [200, { "content-type" => "text/html" }, "<div></div>"] }

    error = assert_raises(Veneer::Unavailable) { @client.island(name: "PostCard") }

    assert_equal "the sidecar sent a body that is not JSON", error.message
  end

  def test_island_raises_unavailable_when_the_answer_does_not_keep_the_contract
    [
      [{ "status" => 200 }, "html"],
      [{ "status" => 200, "html" => 1 }, "html"],
      [{ "html" => ISLAND_HTML }, "status"],
      [{ "status" => "200", "html" => ISLAND_HTML }, "status"],
      [[ISLAND_HTML], "result"]
    ].each do |answer, field|
      @sidecar.answer_json(200, answer)

      error = assert_raises(Veneer::Unavailable) { @client.island(name: "PostCard") }

      assert_equal "the sidecar sent an island that does not keep the contract: #{field}", error.message
    end
  end

  def test_island_refuses_an_invalid_name_and_sends_no_request
    error = assert_raises(ArgumentError) { @client.island(name: "Post Card") }

    assert_includes error.message, '"Post Card"'
    assert_empty @sidecar.requests
  end

  def test_island_refuses_props_that_are_not_a_hash_and_sends_no_request
    assert_raises(ArgumentError) { @client.island(name: "PostCard", props: [1, 2]) }
    assert_empty @sidecar.requests
  end

  def test_island_does_not_use_the_proxy_of_the_environment
    @sidecar.answer_json(200, { "status" => 200, "html" => ISLAND_HTML })
    saved = ENV.fetch("http_proxy", nil)
    ENV["http_proxy"] = @sidecar.url
    client = Veneer::Client.new(sidecar_url: "http://veneer-sidecar.invalid:4300", timeout: 0.5)

    assert_raises(Veneer::Unavailable) { client.island(name: "PostCard") }
    assert_empty @sidecar.requests
  ensure
    ENV["http_proxy"] = saved
  end

  private

  # A port with no server: the connection is refused.
  def closed_port
    server = TCPServer.new("127.0.0.1", 0)
    server.addr[1]
  ensure
    server.close
  end
end
