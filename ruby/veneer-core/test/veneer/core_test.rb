# frozen_string_literal: true

require "test_helper"
require "open3"
require "rbconfig"

# The core has no framework dependency: require "veneer" loads no Rack, no Rails and no Active
# Support. require "veneer-core" (the name of the gem, for Bundler.require) loads the same files.
# The test starts a new Ruby process, because the other tests of this process load Rack.
class CoreTest < Minitest::Test
  LIB = File.expand_path("../../lib", __dir__)

  SCRIPT = <<~RUBY
    require "veneer"
    lib = File.expand_path(ARGV.fetch(0))
    loaded = $LOADED_FEATURES.reject { |path| path.start_with?(lib) }
                             .grep(%r{/(rack|rails|action_\\w+|active_\\w+)(/|\\.rb)})
    frameworks = %w[Rack Rails ActiveSupport ActionDispatch].select { |name| Object.const_defined?(name) }
    print [loaded, frameworks, Veneer::Rack.respond_to?(:page), require("veneer-core")].inspect
  RUBY

  def test_require_veneer_loads_no_framework
    output, status = Open3.capture2e(RbConfig.ruby, "-I", LIB, "-e", SCRIPT, LIB)

    assert_predicate status, :success?, output
    assert_equal "[[], [], true, true]", output
  end

  def test_the_gemspec_has_no_runtime_dependency
    spec = Gem::Specification.load(File.expand_path("../../veneer-core.gemspec", __dir__))

    assert_equal "veneer-core", spec.name
    assert_empty spec.runtime_dependencies
    assert_equal Gem::Requirement.new(">= 3.2"), spec.required_ruby_version
  end
end
