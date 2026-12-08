# frozen_string_literal: true

require "rails/engine"
require "veneer"

module Veneer
  # The engine of veneer-rails: it loads Veneer::FunctionsController (app/controllers) and the
  # rake task veneer:functions.
  class Engine < ::Rails::Engine
    rake_tasks do
      namespace :veneer do
        desc "Write the manifest of the server functions of the routes to OUT"
        task functions: :environment do
          out = ENV.fetch("OUT", "")
          abort "Set OUT to the path of the manifest, for example OUT=app/frontend/server-functions.json" if out.empty?

          Veneer::Functions.write_manifest(out, Veneer::FunctionsRoutes.classes(Rails.application.routes))
          puts "veneer: wrote #{out}"
        end
      end
    end
  end
end
