# frozen_string_literal: true

require "test_helper"
require_relative "../support/rails_app"

# The layout "veneer" of the gem and Veneer.page_html of the core gem (the page of Veneer::Rack,
# and pageHtml() of @veneer-ts/ssr) give the same bytes for the same page and the same asset
# tags. (With no head HTML, the layout has an empty line in the <head>, and Veneer.page_html has
# no line.)
class LayoutTest < ActionDispatch::IntegrationTest
  include Veneer::ResetConfiguration

  PAGE = {
    "status" => 200,
    "head" => "<title>From Rails</title>",
    "body" => "<main><h1>From Rails</h1></main>",
    "headers" => {},
    "state" => { "url" => "/posts/1", "props" => { "post" => { "title" => "From Rails" } } }
  }.freeze

  # The output of test/support/rails_app/app/views/veneer/_assets.html.erb: the tag and a newline.
  ASSETS = %(<script type="module" src="/assets/app.js"></script>\n)

  def setup
    @sidecar = FakeSidecar.new
    Veneer.configure { |config| config.sidecar_url = @sidecar.url }
  end

  def teardown
    @sidecar.stop
    super
  end

  def test_the_layout_of_the_gem_is_the_page_html_of_the_core
    @sidecar.answer_json(200, PAGE)

    get "/posts/1"

    assert_equal Veneer.page_html(Veneer::Result.from_json(PAGE), assets: { head: ASSETS }), response.body
  end
end
