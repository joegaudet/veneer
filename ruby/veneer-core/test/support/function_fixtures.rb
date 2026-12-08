# frozen_string_literal: true

require "json"
require "uri"

# The shared fixtures of the server functions in @veneer-ts/ssr
# (packages/ssr/tests/fixtures/function-*.json). VENEER_ROOT sets the root of the monorepo.
module FunctionFixtures
  ROOT = ENV.fetch("VENEER_ROOT") { File.expand_path("../../../..", __dir__) }

  def self.text(name)
    File.read(File.join(ROOT, "packages/ssr/tests/fixtures", name), encoding: Encoding::UTF_8)
  end

  def self.json(name)
    JSON.parse(text(name))
  end

  CALLS = json("function-calls.json")
  NAMES = json("function-names.json")
  MANIFEST = text("function-manifest.json")
  FORWARD = json("function-forward.json")

  # Writes the JS manifest of function-forward.json to a file in dir. Returns its path.
  def self.js_manifest_file(dir, manifest = FORWARD.fetch("manifest"))
    path = File.join(dir, "js-functions.json")
    File.write(path, JSON.generate(manifest))
    path
  end

  # The cases of the calls for a host of the kind kind ("csrf" or "origin").
  def self.cases(kind)
    CALLS.fetch("cases").select { |entry| ["all", kind].include?(entry.fetch("hosts")) }
  end

  # The body bytes of a request, with the spaces of padTo at the end.
  def self.body(request)
    bytes = request.fetch("body").b
    pad = request["padTo"]
    pad ? bytes + (" " * (pad - bytes.bytesize)) : bytes
  end
end

# The form post cases of packages/ssr/tests/fixtures/form-calls.json.
module FormFixtures
  FIXTURE = FunctionFixtures.json("form-calls.json")

  # The cases for a host of the kind kind ("csrf" or "origin").
  def self.cases(kind)
    FIXTURE.fetch("cases").select { |entry| ["all", kind].include?(entry.fetch("hosts")) }
  end

  # The request of a case with the placeholders replaced, as the "about" of the fixture tells:
  # "{csrf}" is the token (with percent escapes in the body), and "{csrfField}" is
  # "<field>=<token>&" on a host with a CSRF field (field), else nothing.
  def self.request(request, token:, field: nil)
    escaped = URI.encode_www_form_component(token)
    body = request.fetch("body").sub("{csrfField}", field ? "#{field}=#{escaped}&" : "").gsub("{csrf}", escaped)
    headers = request.fetch("headers").transform_values { |value| value == "{csrf}" ? token : value }
    request.merge("body" => body, "headers" => headers)
  end
end
