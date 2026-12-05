# frozen_string_literal: true

require "test_helper"
require_relative "../support/node_sidecar"
require_relative "../support/rails_app"

# The client and the Rails concern with the real render sidecar and a real Ember app in Node.
# Run: bundle exec rake e2e (Node 24 on the PATH, and the packages built).
class SidecarE2E < ActionDispatch::IntegrationTest
  include Veneer::ResetConfiguration

  BODY = '<main><article><h1>From Rails</h1><ul class="tags"><li>a</li><li>b</li></ul></article></main>'
  PROPS = { "post" => { "title" => "From Rails", "tags" => ["a", "b"] } }.freeze

  def setup
    @sidecar = NodeSidecar.instance
    @client = Veneer::Client.new(sidecar_url: @sidecar.url, timeout: 10)
    Veneer.configure do |config|
      config.sidecar_url = @sidecar.url
      config.timeout = 10
    end
  end

  def test_the_sidecar_is_healthy
    assert_predicate @client, :healthy?
  end

  def test_renders_a_post_with_the_props_of_rails
    props = { post: { title: "From Rails", tags: ["a", "b"] } }
    result = @client.render(url: "/posts/3", headers: {}, props:)

    assert_equal 200, result.status
    assert_equal BODY, result.body
    assert_equal({}, result.headers)
    assert_equal({ "url" => "/posts/3", "props" => PROPS }, result.state)
  end

  def test_gives_404_for_a_url_that_no_route_has
    result = @client.render(url: "/nothing/here")

    assert_equal 404, result.status
    assert_equal "", result.body
  end

  def test_a_url_of_a_different_host_is_a_render_error
    error = assert_raises(Veneer::RenderError) { @client.render(url: "//evil.example/posts/1") }

    assert_equal 400, error.status
    assert_equal 'url must be a path on this site, for example "/posts/1"', error.message
  end

  def test_a_rails_action_renders_the_ember_page
    get "/posts/3", headers: { "Accept-Language" => "en" }

    assert_response 200
    state = Veneer.state_tag({ "url" => "/posts/3", "props" => PROPS })
    assert_includes response.body, "<body>#{BODY}#{state}</body>"
  end
end
