# frozen_string_literal: true

require "veneer"

# The six functions of packages/ssr/tests/fixtures/function-calls.json ("functions"), in the
# DSL of Veneer::Functions. The manifest of this class must be function-manifest.json, byte for
# byte. The Rack tests and the rake task use it.
class FixtureFunctions < Veneer::Functions
  # The args of echo, and its result: each type of the schema subset.
  ECHO = proc do
    object :author do
      string :name
      integer :user_id, optional: true
    end
    enum :color, %w[red green blue]
    integer :count, min: 0, max: 10, optional: true
    boolean :flag
    string :note, max: 20, null: true, optional: true
    number :ratio
    array(:tags, max: 3) { string min: 1 }
    string :text
  end

  function :bad_result do
    returns :integer
    run { "three" }
  end

  function :create_comment do
    params do
      integer :post_id, min: 1
      string :body, min: 1, max: 2000
    end
    returns do
      integer :id
      string :body
    end
    run do |post_id:, body:|
      raise ArgumentError, "post_id must be an Integer" unless post_id.is_a?(Integer)

      refresh!
      { id: 3, body: }
    end
  end

  function :echo do
    params(&ECHO)
    returns(&ECHO)
    run { |**args| args }
  end

  function :fail do
    returns :null
    run { raise "secret: the password is hunter2" }
  end

  function :leak do
    returns { integer :id }
    run { { id: 1, password_digest: "secret" } }
  end

  function :nothing do
    returns :null
    run { nil }
  end
end
