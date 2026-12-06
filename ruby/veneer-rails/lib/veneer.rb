# frozen_string_literal: true

require_relative "veneer/version"
require_relative "veneer/errors"
require_relative "veneer/configuration"
require_relative "veneer/result"
require_relative "veneer/client"
require_relative "veneer/state"
require_relative "veneer/island"

# The core of the Rails adapter of Veneer: the configuration, the client of the render sidecar,
# the state tag and the markup of an island. The core uses the Ruby standard library only.
# lib/veneer-rails.rb adds the controller concern, the layout helpers and the island helper for
# Rails.
module Veneer
end
