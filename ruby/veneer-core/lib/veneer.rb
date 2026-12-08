# frozen_string_literal: true

require_relative "veneer/version"
require_relative "veneer/errors"
require_relative "veneer/configuration"
require_relative "veneer/result"
require_relative "veneer/client"
require_relative "veneer/state"
require_relative "veneer/island"
require_relative "veneer/headers"
require_relative "veneer/render"
require_relative "veneer/page_html"
require_relative "veneer/names"
require_relative "veneer/schema"
require_relative "veneer/form"
require_relative "veneer/functions"
require_relative "veneer/js_functions"
require_relative "veneer/rack"
require_relative "veneer/rack_functions"

# The core of the Ruby adapters of Veneer: the configuration, the client of the render sidecar,
# the state tag, the markup of an island, the forwarded headers, the page document with the
# fallback, and Veneer::Rack for each Rack framework. The core uses the Ruby standard library
# only: it loads no framework. The gem veneer-rails adds the controller concern, the layout
# helpers and the island helper for Rails.
module Veneer
end
