# frozen_string_literal: true

require "test_helper"
require_relative "../support/function_fixtures"

# The parts of the form post (Veneer::Form): a port of the form part of
# packages/ssr/src/functions.ts. The cookie reader runs each "pageCookie" case of form-calls.json.
# rack_form_test.rb runs the "cases" through the middleware.
class FormTest < Minitest::Test
  FormFixtures::FIXTURE.fetch("pageCookie").each do |entry|
    define_method("test_page_cookie_#{entry.fetch("name")}") do
      form = Veneer::Form.read_cookie(entry.fetch("cookie"))

      if entry.fetch("form").nil?
        assert_nil form
      else
        assert_equal entry.fetch("form"), form
      end
    end
  end

  def test_the_cookie_reader_gets_nil_for_no_header
    assert_nil Veneer::Form.read_cookie(nil)
  end

  def test_the_cookie_has_the_bytes_of_form_cookie
    entry = FormFixtures::FIXTURE.fetch("pageCookie").first
    value = entry.fetch("cookie").delete_prefix("veneer-form=")

    assert_equal "veneer-form=#{value}; Path=/; Max-Age=60; SameSite=Lax; HttpOnly",
                 Veneer::Form.cookie(entry.fetch("form"), secure: false)
    assert_equal "veneer-form=#{value}; Path=/; Max-Age=60; SameSite=Lax; HttpOnly; Secure",
                 Veneer::Form.cookie(entry.fetch("form"), secure: true)
  end

  def test_the_delete_cookie_of_the_fixture
    assert_equal FormFixtures::FIXTURE.fetch("deleteCookie"), Veneer::Form::COOKIE_DELETE
  end

  def test_the_cookie_present
    assert Veneer::Form.cookie?("a=1; veneer-form=x")
    refute Veneer::Form.cookie?("a=1; my-veneer-form=x")
    refute Veneer::Form.cookie?(nil)
  end

  def test_the_return_path
    assert_equal "/posts/1?a=b", Veneer::Form.return_path("/posts/1?a=b")
    ["//evil.test", "/\\evil", "https://evil.test/", "/a b", "/é", "/a\n//evil.test", "", nil].each do |text|
      assert_equal "/", Veneer::Form.return_path(text), text.inspect
    end
  end

  def test_the_form_body
    assert_equal [["a b", "c+d"], ["e", ""], ["f", ""], ["", "g"]], Veneer::Form.parse_body("a+b=c%2Bd&&e&f=&=g".b)
    assert_equal [["t", "é"]], Veneer::Form.parse_body("t=%C3%A9".b)
    ["t=%FF", "t=%zz", "t=%", "t=\xff".b, "t=%ED%A0%80"].each do |body|
      assert_nil Veneer::Form.parse_body(body.b), body.inspect
    end
  end

  def test_a_form_content_type
    assert Veneer::Form.content_type?("Application/X-WWW-Form-Urlencoded; charset=UTF-8")
    refute Veneer::Form.content_type?("multipart/form-data; boundary=x")
    refute Veneer::Form.content_type?(nil)
  end
end
