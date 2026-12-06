# frozen_string_literal: true

require "veneer"

module Veneer
  # The setting of veneer-rails in the configuration of the core gem veneer-core
  # (ruby/veneer-core).
  class Configuration
    # The layout of render_veneer. The default is "veneer", the layout of the gem. false
    # renders no layout.
    attr_writer :layout

    def layout
      defined?(@layout) ? @layout : "veneer"
    end
  end
end
