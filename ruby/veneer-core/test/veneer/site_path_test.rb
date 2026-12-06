# frozen_string_literal: true

require "test_helper"

# Veneer.site_path?: the check of a URL and of the location of a redirect in Veneer::Rack. It is
# the rule of the sidecar (isPath in packages/ssr/src/parse.ts) and of veneer-django.
class SitePathTest < Minitest::Test
  PATHS = ["/", "/posts/1", "/posts/1?tab=comments&sort=new", "/caf%C3%A9", "/café", "/a//b",
           "/posts/1#top", "/caf\xC3\xA9".b].freeze

  NOT_PATHS = [
    "", "posts/1", "//evil.example/x", "///x", "/\\evil.example/x", "/a\\b", "https://evil.example/x",
    "/x y", "/x\ty", "/x\ny", "/x\r\nset-cookie: a=b", "/x\u0000", "/x\u001f", "/x\u007f", "/x y",
    "/x y", "/x　y", "/caf\xC3".dup.force_encoding(Encoding::UTF_8), nil, 1, :/
  ].freeze

  PATHS.each_with_index do |path, index|
    define_method("test_a_path_#{index}") { assert Veneer.site_path?(path), path.inspect }
  end

  NOT_PATHS.each_with_index do |value, index|
    define_method("test_not_a_path_#{index}") { refute Veneer.site_path?(value), value.inspect }
  end
end
