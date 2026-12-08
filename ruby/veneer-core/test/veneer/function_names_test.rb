# frozen_string_literal: true

require "test_helper"
require_relative "../support/function_fixtures"

# The names of functions and keys: kebab case on the wire, snake case in Ruby. The cases are
# packages/ssr/tests/fixtures/function-names.json.
class FunctionNamesTest < Minitest::Test
  NAMES = FunctionFixtures::NAMES

  def test_each_valid_name_converts_in_each_direction
    NAMES.fetch("valid").each do |entry|
      assert_equal entry.fetch("snake"), Veneer.kebab_to_snake(entry.fetch("kebab"))
      assert_equal entry.fetch("kebab"), Veneer.snake_to_kebab(entry.fetch("snake"))
      assert Veneer.function_name?(entry.fetch("kebab"))
    end
  end

  def test_a_name_that_is_not_in_kebab_case_is_refused
    NAMES.fetch("invalidKebab").each do |name|
      refute Veneer.function_name?(name), name
      error = assert_raises(ArgumentError) { Veneer.kebab_to_snake(name) }
      assert_equal "#{JSON.generate(name)} is not a name in kebab case", error.message
    end
  end

  def test_a_name_that_is_not_in_snake_case_is_refused
    NAMES.fetch("invalidSnake").each do |name|
      error = assert_raises(ArgumentError) { Veneer.snake_to_kebab(name) }
      assert_equal "#{JSON.generate(name)} is not a name in snake case", error.message
    end
  end

  def test_a_symbol_in_snake_case_converts
    assert_equal "post-id", Veneer.snake_to_kebab(:post_id)
  end

  def test_a_value_that_is_not_a_string_is_not_a_name
    refute Veneer.function_name?(nil)
    refute Veneer.function_name?(:echo)
  end
end
