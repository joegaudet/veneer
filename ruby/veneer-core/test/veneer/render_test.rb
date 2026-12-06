# frozen_string_literal: true

require "test_helper"

# Veneer.render_page and Veneer.render_island: a render with the fallback of the configuration.
# Each adapter (Veneer::Rack, veneer-rails) uses them.
class RenderTest < Minitest::Test
  include Veneer::ResetConfiguration

  PROPS = { "post" => { "title" => "Hello" } }.freeze

  RESULT = {
    "status" => 200,
    "head" => "<title>Hello</title>",
    "body" => "<main><h1>Hello</h1></main>",
    "headers" => { "x-rendered-by" => "veneer" },
    "state" => { "url" => "/posts/1", "props" => PROPS }
  }.freeze

  ISLAND = '<div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>' \
           '{"post":{"title":"Hello"}}</script><div data-veneer-root><article>Hello</article></div></div>'

  FALLBACK_ISLAND = '<div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>' \
                    '{"post":{"title":"Hello"}}</script><div data-veneer-root></div></div>'

  def setup
    @sidecar = FakeSidecar.new
    Veneer.configure do |config|
      config.sidecar_url = @sidecar.url
      config.timeout = 0.5
    end
  end

  def teardown
    @sidecar.stop
    super
  end

  def test_render_page_gives_the_result_of_the_sidecar
    @sidecar.answer_json(200, RESULT)

    result = Veneer.render_page(url: "/posts/1", headers: { "accept-language" => "fr" }, props: PROPS)

    assert_equal Veneer::Result.from_json(RESULT), result
    assert_equal({ "url" => "/posts/1", "headers" => { "accept-language" => "fr" }, "props" => PROPS },
                 @sidecar.requests.last.json)
  end

  def test_render_page_gives_the_fallback_result_when_the_sidecar_is_down
    @sidecar.stop
    errors = []

    result = Veneer.render_page(url: "/posts/1?tab=a", props: PROPS) { |error| errors << error }

    assert_equal Veneer::Result.fallback(url: "/posts/1?tab=a", props: PROPS), result
    assert_equal 1, errors.size
    assert_instance_of Veneer::Unavailable, errors.first
  end

  def test_render_page_gives_the_fallback_result_when_the_sidecar_answers_500
    @sidecar.answer_json(500, { "error" => "the render failed" })
    errors = []

    result = Veneer.render_page(url: "/", props: {}) { |error| errors << error.message }

    assert_equal Veneer::Result.fallback(url: "/", props: {}), result
    assert_equal ["the sidecar answered 500: the render failed"], errors
  end

  def test_render_page_needs_no_block
    @sidecar.stop

    assert_equal Veneer::Result.fallback(url: "/", props: {}), Veneer.render_page(url: "/")
  end

  def test_render_page_raises_unavailable_when_the_fallback_is_off
    @sidecar.stop
    Veneer.config.fallback = false

    assert_raises(Veneer::Unavailable) do
      Veneer.render_page(url: "/") { flunk "no fallback" }
    end
  end

  def test_render_page_raises_a_render_error_on_400
    @sidecar.answer_json(400, { "error" => "props must be an object" })

    error = assert_raises(Veneer::RenderError) do
      Veneer.render_page(url: "/") { flunk "no fallback for a 4xx" }
    end

    assert_equal "props must be an object", error.message
  end

  def test_render_page_uses_the_client_of_the_argument
    @sidecar.answer_json(200, RESULT)
    Veneer.config.sidecar_url = "http://127.0.0.1:1"

    Veneer.render_page(url: "/", client: Veneer::Client.new(sidecar_url: @sidecar.url, timeout: 0.5))

    assert_equal 1, @sidecar.requests.size
  end

  def test_the_fallback_result
    result = Veneer::Result.fallback(url: "/posts/1", props: PROPS)

    assert_equal 200, result.status
    assert_equal "", result.head
    assert_equal "", result.body
    assert_equal({}, result.headers)
    assert_equal({ "url" => "/posts/1", "props" => PROPS }, result.state)
    refute_predicate result, :redirect?
  end

  def test_render_island_gives_the_markup_of_the_sidecar
    @sidecar.answer_json(200, { "status" => 200, "html" => ISLAND })

    html = Veneer.render_island(name: "PostCard", props: PROPS, headers: { "accept-language" => "fr" })

    assert_equal ISLAND, html
    assert_equal({ "name" => "PostCard", "props" => PROPS, "headers" => { "accept-language" => "fr" } },
                 @sidecar.requests.last.json)
  end

  def test_render_island_gives_the_markup_with_an_empty_body_when_the_sidecar_is_down
    @sidecar.stop
    errors = []

    html = Veneer.render_island(name: "PostCard", props: PROPS) { |error| errors << error }

    assert_equal FALLBACK_ISLAND, html
    assert_instance_of Veneer::Unavailable, errors.first
  end

  def test_render_island_raises_unavailable_when_the_fallback_is_off
    @sidecar.answer_json(500, { "error" => "the render failed" })
    Veneer.config.fallback = false

    assert_raises(Veneer::Unavailable) do
      Veneer.render_island(name: "PostCard") { flunk "no fallback" }
    end
  end

  def test_render_island_raises_a_render_error_for_an_unknown_island
    @sidecar.answer_json(404, { "error" => "no island Nope" })

    error = assert_raises(Veneer::RenderError) do
      Veneer.render_island(name: "Nope") { flunk "no fallback for a 4xx" }
    end

    assert_equal 404, error.status
  end

  def test_render_island_refuses_a_bad_name_and_sends_no_request
    assert_raises(ArgumentError) { Veneer.render_island(name: "Post Card") }
    assert_raises(ArgumentError) { Veneer.render_island(name: "PostCard", props: [1]) }
    assert_empty @sidecar.requests
  end

  def test_render_island_uses_the_client_of_the_argument
    @sidecar.answer_json(200, { "status" => 200, "html" => ISLAND })
    Veneer.config.sidecar_url = "http://127.0.0.1:1"

    client = Veneer::Client.new(sidecar_url: @sidecar.url, timeout: 0.5)

    assert_equal ISLAND, Veneer.render_island(name: "PostCard", props: PROPS, client:)
  end
end
