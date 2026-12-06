# frozen_string_literal: true

# The entry of the gem: Bundler requires this file. It loads the core gem veneer-core (require
# "veneer": the configuration, the client, the state tag and the island markup), the setting
# layout, the controller concern Veneer::Rendering, the layout helpers and the island helper
# (veneer_island, in each view).
require "veneer"
require_relative "veneer/layout"
require_relative "veneer/rendering"
require_relative "veneer/island_helper"
