# frozen_string_literal: true

# The entry of the gem: Bundler requires this file. It loads the core gem veneer-core (require
# "veneer": the configuration, the client, the state tag and the island markup), the setting
# layout, the controller concern Veneer::Rendering, the layout helpers and the island helper
# (veneer_island, in each view), the route helper veneer_functions and the engine (the controller
# of the server functions and the rake task veneer:functions).
require "veneer"
require_relative "veneer/layout"
require_relative "veneer/rendering"
require_relative "veneer/island_helper"
require_relative "veneer/functions_routes"
require_relative "veneer/engine"
