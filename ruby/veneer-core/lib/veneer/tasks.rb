# frozen_string_literal: true

require "rake"
require "veneer"

# The rake task veneer:functions for a Rack app. Require this file and the files of your
# functions in the Rakefile:
#
#   require "veneer/tasks"
#   require_relative "functions/comment_functions"
#
#   $ bundle exec rake veneer:functions OUT=frontend/server-functions.json
#
# The task writes the manifest of each subclass of Veneer::Functions that the Rakefile loaded.
# (veneer-rails has its own task, which reads the classes of the routes.)
namespace :veneer do
  desc "Write the manifest of the server functions to OUT"
  task :functions do
    out = ENV.fetch("OUT", "")
    abort "Set OUT to the path of the manifest, for example OUT=frontend/server-functions.json" if out.empty?

    Veneer::Functions.write_manifest(out, Veneer::Functions.descendants)
    puts "veneer: wrote #{out}"
  end
end
