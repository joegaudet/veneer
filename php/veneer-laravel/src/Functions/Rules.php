<?php

declare(strict_types=1);

namespace Veneer\Laravel\Functions;

use InvalidArgumentException;

/**
 * Converts the Laravel rules of a function to the JSON Schema of the manifest
 * (readSchema() of packages/ssr/src/functions.ts). The rules only make the schema: Schema checks
 * the args, not the validator of Laravel.
 *
 * The rules that convert: required, nullable, string, integer, numeric, boolean, array, min:N,
 * max:N and in:A,B. A key with a dot is a key of an object (`author.user_id`), and `.*` is the
 * items of a list (`tags.*`). Each key needs its own rules, also `author` and `items.*`.
 * Each other rule throws an InvalidArgumentException that names the key and the rule.
 */
final class Rules
{
    /** The type rules of Laravel and their JSON Schema types. */
    private const TYPES = ['string' => 'string', 'integer' => 'integer', 'numeric' => 'number', 'boolean' => 'boolean', 'array' => 'array'];

    private const MAX_SAFE_INTEGER = 9007199254740991;

    /**
     * The JSON Schema of the rules. An array with keys (['post_id' => 'required|integer']) or []
     * gives an object schema. A rule string ('integer') or a list of rules (['nullable',
     * 'string']) gives the schema of one value.
     *
     * @throws InvalidArgumentException for a rule that cannot convert
     */
    public static function schema(array|string $rules): array
    {
        if (is_string($rules) || ($rules !== [] && array_is_list($rules))) {
            return self::convert(['rules' => $rules, 'keys' => [], 'items' => null], 'value');
        }
        $root = ['rules' => 'array', 'keys' => [], 'items' => null];
        foreach ($rules as $key => $rule) {
            $key = (string) $key;
            $segments = explode('.', $key);
            if (! Names::isSnake($segments[0])) {
                throw new InvalidArgumentException(json_encode($key).' is not a name in snake case');
            }
            $node = &$root;
            foreach ($segments as $segment) {
                if ($segment === '*') {
                    $node['items'] ??= ['rules' => null, 'keys' => [], 'items' => null];
                    $node = &$node['items'];
                } elseif (Names::isSnake($segment)) {
                    $node['keys'][$segment] ??= ['rules' => null, 'keys' => [], 'items' => null];
                    $node = &$node['keys'][$segment];
                } else {
                    throw new InvalidArgumentException(json_encode($key).' is not a name in snake case');
                }
            }
            $node['rules'] = $rule;
            unset($node);
        }

        return self::convert($root, '');
    }

    /** The schema of one node: its rules, and the nodes of its keys or of its items. */
    private static function convert(array $node, string $key): array
    {
        if ($node['rules'] === null) {
            throw new InvalidArgumentException(json_encode($key)." has no rules. Add a rule for it, for example 'array'");
        }
        $rules = self::parse($node['rules'], $key);
        $type = $rules['type'];
        if ($type !== 'array' && ($node['keys'] !== [] || $node['items'] !== null)) {
            $child = $node['items'] !== null ? '*' : array_key_first($node['keys']);
            throw new InvalidArgumentException(json_encode("{$key}.{$child}").': '.json_encode($key).' is not an array');
        }
        if (array_key_exists('in', $rules)) {
            return self::enum($rules, $key);
        }
        $schema = match ($type) {
            'string' => ['type' => 'string', ...self::counts($rules, $key, 'minLength', 'maxLength')],
            'integer', 'number' => ['type' => $type, ...self::bounds($rules, $key)],
            'boolean' => ['type' => 'boolean', ...self::none($rules, $key, 'boolean')],
            'array' => self::array($node, $rules, $key),
        };
        if ($rules['nullable']) {
            $schema['type'] = [$schema['type'], 'null'];
        }

        return $schema;
    }

    /** A list (items) or an object (keys). */
    private static function array(array $node, array $rules, string $key): array
    {
        // The root is the args object, also with no keys.
        $object = $node['items'] === null && ($node['keys'] !== [] || $key === '');
        $list = $node['items'] !== null && $node['keys'] === [];
        if (! $object && ! $list) {
            throw new InvalidArgumentException(json_encode($key).": an array needs rules for its keys ({$key}.key) or its items ({$key}.*)");
        }
        if ($list) {
            return ['type' => 'array', 'items' => self::convert($node['items'], "{$key}.*"), ...self::counts($rules, $key, 'minItems', 'maxItems')];
        }
        self::none($rules, $key, 'an object');
        $properties = [];
        $required = [];
        foreach ($node['keys'] as $name => $child) {
            $wire = Names::snakeToKebab((string) $name);
            $properties[$wire] = self::convert($child, $key === '' ? (string) $name : "{$key}.{$name}");
            if (self::parse($child['rules'], $name)['required']) {
                $required[] = $wire;
            }
        }

        return ['type' => 'object', 'properties' => $properties, 'required' => $required, 'additionalProperties' => false];
    }

    /** An enum: the values of in, strings or integers. */
    private static function enum(array $rules, string $key): array
    {
        if ($rules['nullable']) {
            throw new InvalidArgumentException(json_encode($key).': an enum (in) cannot be nullable');
        }
        if (array_key_exists('min', $rules) || array_key_exists('max', $rules)) {
            throw new InvalidArgumentException(json_encode($key).': an enum (in) cannot have min or max');
        }
        if (! in_array($rules['type'], [null, 'string', 'integer'], true)) {
            throw new InvalidArgumentException(json_encode($key).': in needs the type string or integer');
        }
        $values = array_map(fn (?string $value) => $value ?? '', $rules['in']);
        if ($rules['type'] === 'integer') {
            $values = array_map(function (string $value) use ($key) {
                if (preg_match('/^-?(0|[1-9][0-9]*)\z/', $value) !== 1 || abs((float) $value) > self::MAX_SAFE_INTEGER) {
                    throw new InvalidArgumentException(json_encode($key).': each value of in must be an integer');
                }

                return (int) $value;
            }, $values);
        }
        if (count(array_unique($values, SORT_REGULAR)) !== count($values)) {
            throw new InvalidArgumentException(json_encode($key).': in has a value two times');
        }

        return ['enum' => $values];
    }

    /** minLength and maxLength, or minItems and maxItems: integers of 0 or more. */
    private static function counts(array $rules, string $key, string $low, string $high): array
    {
        $schema = [];
        foreach (['min' => $low, 'max' => $high] as $rule => $name) {
            if (array_key_exists($rule, $rules)) {
                if (preg_match('/^(0|[1-9][0-9]*)\z/', $rules[$rule]) !== 1 || (float) $rules[$rule] > self::MAX_SAFE_INTEGER) {
                    throw new InvalidArgumentException(json_encode($key).": {$rule} must be an integer of 0 or more");
                }
                $schema[$name] = (int) $rules[$rule];
            }
        }

        return self::ordered($schema, $key, $low, $high);
    }

    /** minimum and maximum: numbers. */
    private static function bounds(array $rules, string $key): array
    {
        $schema = [];
        foreach (['min' => 'minimum', 'max' => 'maximum'] as $rule => $name) {
            if (array_key_exists($rule, $rules)) {
                $text = trim($rules[$rule]);
                if (! is_numeric($text) || ! is_finite((float) $text)) {
                    throw new InvalidArgumentException(json_encode($key).": {$rule} must be a number");
                }
                $schema[$name] = preg_match('/^-?[0-9]+\z/', $text) === 1 && abs((float) $text) <= self::MAX_SAFE_INTEGER ? (int) $text : (float) $text;
            }
        }

        return self::ordered($schema, $key, 'minimum', 'maximum');
    }

    private static function ordered(array $schema, string $key, string $low, string $high): array
    {
        if (isset($schema[$low], $schema[$high]) && $schema[$low] > $schema[$high]) {
            throw new InvalidArgumentException(json_encode($key).': min must not be more than max');
        }

        return $schema;
    }

    /** No min and no max: a boolean or an object has no limits. */
    private static function none(array $rules, string $key, string $what): array
    {
        foreach (['min', 'max'] as $rule) {
            if (array_key_exists($rule, $rules)) {
                throw new InvalidArgumentException(json_encode($key).": the rule \"{$rule}\" does not apply to {$what}");
            }
        }

        return [];
    }

    /**
     * The rules of one key, from a rule string ('required|integer|min:1') or a list of rule
     * strings: type, required, nullable, and min, max and in when the rules have them.
     */
    private static function parse(mixed $rules, string $key): array
    {
        if (is_string($rules)) {
            $rules = explode('|', $rules);
        }
        if (! is_array($rules) || ! array_is_list($rules)) {
            throw new InvalidArgumentException(json_encode($key).': the rules must be a string or a list of strings');
        }
        $parsed = ['type' => null, 'required' => false, 'nullable' => false];
        $types = [];
        foreach ($rules as $rule) {
            if (! is_string($rule)) {
                throw new InvalidArgumentException(json_encode($key).': each rule must be a string. A rule object, such as Rule::in(), cannot convert to the JSON Schema of the manifest');
            }
            [$name, $argument] = array_pad(explode(':', $rule, 2), 2, null);
            match (true) {
                $argument === null && ($name === 'required' || $name === 'nullable') => $parsed[$name] = true,
                $argument === null && isset(self::TYPES[$name]) => $types[] = self::TYPES[$name],
                $argument !== null && ($name === 'min' || $name === 'max') => $parsed[$name] = $argument,
                // https://laravel.com/docs/12.x/validation#rule-in: the values are CSV.
                $argument !== null && $name === 'in' => $parsed['in'] = str_getcsv($argument, ',', '"', ''),
                default => throw new InvalidArgumentException(json_encode($key).": the rule \"{$name}\" cannot convert to the JSON Schema of the manifest. "
                    .'The rules that convert: required, nullable, string, integer, numeric, boolean, array, min, max and in'),
            };
        }
        $types = array_values(array_unique($types));
        if (count($types) > 1 || ($types === [] && ! array_key_exists('in', $parsed))) {
            throw new InvalidArgumentException(json_encode($key).' needs one type rule: string, integer, numeric, boolean or array');
        }
        $parsed['type'] = $types[0] ?? null;

        return $parsed;
    }
}
