# frozen_string_literal: true

require "test_helper"
require_relative "../support/state_tag_cases"

# Veneer.state_tag must give the same bytes as stateScript() of @veneer-ts/ssr. The expected tags
# are in test/support/state_tag_cases.rb. That file tells how to make them again with Node.
class StateTagTest < Minitest::Test
  StateTagCases::ALL.each do |name, entry|
    define_method("test_#{name.tr(" ,", "__")}") do
      assert_equal entry.fetch(:tag), Veneer.state_tag(entry.fetch(:state)).to_str
    end
  end

  def test_the_id_is_the_id_that_the_browser_reads
    assert_equal "veneer-state", Veneer::STATE_ID
  end

  def test_the_tag_is_utf_8
    tag = Veneer.state_tag({ url: "/", props: { name: "café" } })

    assert_equal Encoding::UTF_8, tag.encoding
    assert_predicate tag, :valid_encoding?
  end

  def test_a_result_of_the_sidecar_gives_its_state
    @sidecar = FakeSidecar.new
    @sidecar.answer_json(
      200,
      {
        "status" => 200, "head" => "", "body" => "", "headers" => {},
        "state" => { "url" => "/posts/3", "props" => { "post" => { "title" => "From Rails" } } }
      }
    )

    result = Veneer::Client.new(sidecar_url: @sidecar.url).render(url: "/posts/3")

    assert_equal StateTagCases::ALL.fetch("string keys, as the sidecar sends them").fetch(:tag),
                 Veneer.state_tag(result.state).to_str
  ensure
    @sidecar&.stop
  end
end
