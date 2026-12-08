# frozen_string_literal: true

require "json"

module Veneer
  # The forms of a name, as in packages/ssr/src/functions.ts. The wire uses kebab case (the name
  # of a function and each key of the args and of the result). Ruby uses snake case.
  KEBAB = /\A[a-z][a-z0-9]*(?:-[a-z][a-z0-9]*)*\z/
  SNAKE = /\A[a-z][a-z0-9]*(?:_[a-z][a-z0-9]*)*\z/

  # True for a String in kebab case: the form of a function name on the wire.
  def self.function_name?(name)
    name.is_a?(String) && KEBAB.match?(name)
  end

  # "post-id" to "post_id". Raises ArgumentError for a name that is not in kebab case.
  def self.kebab_to_snake(name)
    name_in(name, KEBAB, "kebab").tr("-", "_")
  end

  # "post_id" (or :post_id) to "post-id". Raises ArgumentError for a name that is not in snake
  # case.
  def self.snake_to_kebab(name)
    name_in(name.to_s, SNAKE, "snake").tr("_", "-")
  end

  def self.name_in(name, pattern, form)
    raise ArgumentError, "#{JSON.generate(name)} is not a name in #{form} case" unless pattern.match?(name)

    name
  end
  private_class_method :name_in
end
