<?php

declare(strict_types=1);

namespace Veneer\Laravel\Functions;

use InvalidArgumentException;

/**
 * The names of functions and keys. The wire uses kebab case (`post-id`), and PHP uses snake case
 * (`post_id`). It is the name part of packages/ssr/src/functions.ts.
 */
final class Names
{
    // \z, not $: $ also matches before a newline at the end.
    private const KEBAB = '/^[a-z][a-z0-9]*(?:-[a-z][a-z0-9]*)*\z/';

    private const SNAKE = '/^[a-z][a-z0-9]*(?:_[a-z][a-z0-9]*)*\z/';

    /** True for a name in kebab case: the form of a function name and a key on the wire. */
    public static function isFunctionName(mixed $name): bool
    {
        return is_string($name) && preg_match(self::KEBAB, $name) === 1;
    }

    /** True for a name in snake case: the form of a function name and a key in PHP. */
    public static function isSnake(mixed $name): bool
    {
        return is_string($name) && preg_match(self::SNAKE, $name) === 1;
    }

    /**
     * `post-id` to `post_id`.
     *
     * @throws InvalidArgumentException when the name is not in kebab case
     */
    public static function kebabToSnake(string $name): string
    {
        if (! self::isFunctionName($name)) {
            throw new InvalidArgumentException(json_encode($name).' is not a name in kebab case');
        }

        return str_replace('-', '_', $name);
    }

    /**
     * `post_id` to `post-id`.
     *
     * @throws InvalidArgumentException when the name is not in snake case
     */
    public static function snakeToKebab(string $name): string
    {
        if (! self::isSnake($name)) {
            throw new InvalidArgumentException(json_encode($name).' is not a name in snake case');
        }

        return str_replace('_', '-', $name);
    }
}
