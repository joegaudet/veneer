# frozen_string_literal: true

require "veneer"

module Veneer
  # The settings of veneer-rails in the configuration of the core gem veneer-core
  # (ruby/veneer-core).
  class Configuration
    # The context of a call of a JS function (see js_functions_manifest): a proc that gets the
    # controller of the call and gives a Hash of JSON values, for example
    # ->(controller) { { user: controller.send(:current_user)&.id } }. The sidecar gives it to the
    # function. The default is nil: the context is {}.
    attr_accessor :function_context

    # The layout of render_veneer. The default is "veneer", the layout of the gem. false
    # renders no layout.
    attr_writer :layout

    def layout
      defined?(@layout) ? @layout : "veneer"
    end
  end
end
