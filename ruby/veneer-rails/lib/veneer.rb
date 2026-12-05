# frozen_string_literal: true

require_relative "veneer/version"
require_relative "veneer/errors"
require_relative "veneer/configuration"
require_relative "veneer/result"
require_relative "veneer/client"
require_relative "veneer/state"

# The core of the Rails adapter of Veneer: the configuration, the client of the render sidecar
# and the state tag. The core uses the Ruby standard library only. lib/veneer-rails.rb adds the
# controller concern and the layout helpers for Rails.
module Veneer
end
