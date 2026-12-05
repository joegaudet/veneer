# frozen_string_literal: true

require "minitest/autorun"
require "veneer"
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
