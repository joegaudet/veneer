# frozen_string_literal: true

# The entry of the gem: Bundler requires this file. It loads the core (lib/veneer.rb), the
# controller concern Veneer::Rendering, the layout helpers and the island helper (veneer_island,
# in each view).
require_relative "veneer"
require_relative "veneer/rendering"
require_relative "veneer/island_helper"
