# frozen_string_literal: true

require "test_helper"
require_relative "../support/page_html_cases"
require_relative "../support/state_tag_cases"

# Veneer.page_html must give the same bytes as pageHtml() of @veneer-ts/ssr. The expected
# documents are in test/support/page_html_cases.rb (that file tells how to make them again with
# Node), and in the shared cases of @veneer-ts/ssr.
class PageHtmlTest < Minitest::Test
  include Veneer::ResetConfiguration

  Page = Struct.new(:head, :body, :state, keyword_init: true)

  # The shared cases of the tests of pageHtml() in @veneer-ts/ssr. Node, Ruby and each other host
  # must give the same bytes. VENEER_ROOT sets the root of the monorepo.
  SHARED_FIXTURE = File.join(ENV.fetch("VENEER_ROOT") { File.expand_path("../../../..", __dir__) },
                             "packages/ssr/tests/fixtures/page-html.json")

  PageHtmlCases::ALL.each do |name, entry|
    define_method("test_#{name.tr(" ,", "__")}") do
      page = Page.new(**entry.fetch(:page))

      assert_equal entry.fetch(:html), Veneer.page_html(page, **entry.fetch(:options))
    end
  end

  def test_the_shared_cases_of_veneer_ts_ssr
    cases = JSON.parse(File.read(SHARED_FIXTURE, encoding: Encoding::UTF_8))

    refute_empty cases
    cases.each do |entry|
      page = Page.new(**entry.fetch("page").transform_keys(&:to_sym))
      options = entry.fetch("options")
      html = Veneer.page_html(page, assets: options.fetch("assets", {}), lang: options["lang"],
                                    root_id: options["rootId"])

      assert_equal entry.fetch("html"), html, entry.fetch("name")
    end
  end

  def test_the_state_tag_has_the_bytes_of_state_tag
    StateTagCases::ALL.each_value do |entry|
      html = Veneer.page_html(Page.new(head: "", body: "", state: entry.fetch(:state)), assets: {})

      assert_equal entry.fetch(:tag), html[%r{<body>(.*)</body>}, 1]
    end
  end

  def test_a_result_of_the_sidecar_is_a_page
    entry = PageHtmlCases::ALL.fetch("a page of the sidecar with a module script")
    result = Veneer::Result.new(status: 200, headers: {}, **entry.fetch(:page))

    assert_equal entry.fetch(:html), Veneer.page_html(result, **entry.fetch(:options))
  end

  def test_the_fallback_page
    entry = PageHtmlCases::ALL.fetch("the fallback with no options")
    state = entry.fetch(:page).fetch(:state)

    assert_equal entry.fetch(:html), Veneer.fallback_page_html(state)
    assert_equal entry.fetch(:html),
                 Veneer.page_html(Veneer::Result.fallback(url: state.fetch("url"), props: state.fetch("props")))
  end

  def test_the_options_come_from_the_configuration
    entry = PageHtmlCases::ALL.fetch("Unicode, two style sheets, HTML for the head and the body, lang and root_id")
    options = entry.fetch(:options)
    Veneer.configure do |config|
      config.assets = options.fetch(:assets)
      config.lang = options.fetch(:lang)
      config.root_id = options.fetch(:root_id)
    end

    state = entry.fetch(:page).fetch(:state)
    assert_equal entry.fetch(:html), Veneer.page_html(Page.new(**entry.fetch(:page)))
    assert_equal Veneer.page_html(Page.new(head: "", body: "", state:), **options), Veneer.fallback_page_html(state)
  end

  def test_the_assets_can_have_string_keys
    html = Veneer.page_html(Page.new(head: "", body: "", state: { url: "/", props: {} }),
                            assets: { "scripts" => ["/app.js"], "head" => "<base href=\"/\">" })

    assert_includes html, %(    <script type="module" src="/app.js"></script>\n    <base href="/">\n  </head>)
  end

  def test_the_document_is_utf_8
    html = Veneer.page_html(Page.new(head: "", body: "<p>café</p>", state: { url: "/", props: {} }))

    assert_equal Encoding::UTF_8, html.encoding
    assert_predicate html, :valid_encoding?
  end

  def test_refuses_html_that_is_not_a_string
    state = { url: "/", props: {} }

    assert_raises(ArgumentError) { Veneer.page_html(Page.new(head: nil, body: "", state:)) }
    assert_raises(ArgumentError) { Veneer.page_html(Page.new(head: "", body: 1, state:)) }
  end

  def test_refuses_assets_that_do_not_keep_the_form
    page = Page.new(head: "", body: "", state: { url: "/", props: {} })
    [
      [{ script: ["/app.js"] }, "assets has no key script. The keys are styles, scripts, head, body."],
      [{ scripts: "/app.js" }, "assets[:scripts] must be an Array of Strings"],
      [{ styles: [1] }, "assets[:styles] must be an Array of Strings"],
      [{ head: ["<base>"] }, "assets[:head] must be a String"],
      [{ body: nil }, "assets[:body] must be a String"],
      [["/app.js"], "assets must be a Hash, for example { scripts: [\"/assets/app.js\"] }"]
    ].each do |assets, message|
      error = assert_raises(ArgumentError) { Veneer.page_html(page, assets:) }

      assert_equal message, error.message
    end
  end

  def test_refuses_a_lang_or_a_root_id_that_is_not_a_string
    page = Page.new(head: "", body: "", state: { url: "/", props: {} })

    assert_raises(ArgumentError) { Veneer.page_html(page, lang: :en) }
    assert_raises(ArgumentError) { Veneer.page_html(page, root_id: 1) }
  end
end
