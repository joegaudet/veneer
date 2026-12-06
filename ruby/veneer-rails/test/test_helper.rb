# frozen_string_literal: true

require "minitest/autorun"
# The gem as Bundler loads it in an app: the core gem (require "veneer") and the Rails parts.
require "veneer-rails"
require_relative "support/fake_sidecar"

module Veneer
  # Gives each test the default configuration again.
  module ResetConfiguration
    def teardown
      super
      Veneer.reset_configuration!
    end
  end
end
