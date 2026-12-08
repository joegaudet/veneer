<?php

declare(strict_types=1);

namespace Veneer\Laravel\Functions;

use InvalidArgumentException;
use JsonException;
use stdClass;

/**
 * Reads the JS manifest: the file that `veneer manifest <module> --runtime js --out FILE` writes
 * for the functions that run in the render sidecar. The checks are a port of parseManifest() and
 * readSchema() of packages/ssr/src/functions.ts, with the same messages.
 */
final class Manifest
{
    private const TYPES = ['string', 'integer', 'number', 'boolean', 'null', 'array', 'object'];

    private const KEYS = [
        'string' => ['minLength', 'maxLength'],
        'integer' => ['minimum', 'maximum'],
        'number' => ['minimum', 'maximum'],
        'boolean' => [],
        'null' => [],
        'array' => ['items', 'minItems', 'maxItems'],
        'object' => ['properties', 'required', 'additionalProperties'],
    ];

    private const COUNTS = ['minLength', 'maxLength', 'minItems', 'maxItems'];

    private const MAX_SAFE_INTEGER = 9007199254740991;

    /**
     * The functions of the JS manifest at $path, each with the runtime "js" and no code.
     *
     * @return list<ServerFunction>
     *
     * @throws InvalidArgumentException when the file is not there, is not JSON or is not a JS manifest
     */
    public static function readJs(string $path): array
    {
        $fail = fn (string $message) => new InvalidArgumentException("the JS manifest {$path}: {$message}");
        $text = is_file($path) ? file_get_contents($path) : false;
        if ($text === false) {
            throw $fail('cannot read the file');
        }
        try {
            // Objects as stdClass first, so the checks see the difference between {} and [].
            $value = json_decode($text, false, 512, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            throw $fail('the file is not JSON');
        }
        try {
            self::check($value);
        } catch (InvalidArgumentException $error) {
            throw $fail($error->getMessage());
        }
        // The schemas as arrays, the form of Rules::schema() and Schema::checkArgs().
        $functions = json_decode($text, true, 512, JSON_THROW_ON_ERROR)['functions'];

        return array_map(function (array $entry) {
            $function = new ServerFunction($entry['name'], $entry['args'], null, 'js');
            $function->result = $entry['result'];

            return $function;
        }, $functions);
    }

    private static function check(mixed $value): void
    {
        if (! $value instanceof stdClass) {
            self::fail('a manifest must be an object');
        }
        foreach (array_keys(get_object_vars($value)) as $key) {
            if ($key !== 'version' && $key !== 'functions') {
                self::fail("a manifest has no key \"{$key}\"");
            }
        }
        if (($value->version ?? null) !== 1) {
            self::fail('version must be 1');
        }
        $list = $value->functions ?? null;
        if (! is_array($list)) {
            self::fail('functions must be a list');
        }
        $seen = [];
        foreach ($list as $index => $entry) {
            if (! $entry instanceof stdClass) {
                self::fail("functions.{$index} must be an object");
            }
            $name = $entry->name ?? null;
            if (! Names::isFunctionName($name)) {
                self::fail("functions.{$index}: name must be in kebab case");
            }
            foreach (array_keys(get_object_vars($entry)) as $key) {
                if (! in_array($key, ['name', 'runtime', 'args', 'result'], true)) {
                    self::fail("{$name}: a function has no key \"{$key}\"");
                }
            }
            if (isset($seen[$name])) {
                self::fail("two functions have the name {$name}");
            }
            $seen[$name] = true;
            // A JS manifest has only the functions of the sidecar.
            if (($entry->runtime ?? null) !== 'js') {
                self::fail("{$name}: runtime must be \"js\"");
            }
            $args = $entry->args ?? null;
            self::schema($args, "{$name}.args");
            if (($args->type ?? null) !== 'object') {
                self::fail("{$name}.args: args must be an object schema that cannot be null");
            }
            self::schema($entry->result ?? null, "{$name}.result");
        }
    }

    /** Checks that $value is a schema of the subset: readSchema(). */
    private static function schema(mixed $value, string $path): void
    {
        $fail = fn (string $message) => self::fail("{$path}: {$message}");
        if (! $value instanceof stdClass) {
            $fail('a schema must be an object');
        }
        $entries = get_object_vars($value);
        if (array_key_exists('enum', $entries)) {
            foreach (array_keys($entries) as $key) {
                if ($key !== 'enum') {
                    $fail("an enum has no key \"{$key}\"");
                }
            }
            $values = $entries['enum'];
            if (! is_array($values) || $values === []) {
                $fail('enum must be a list of values');
            }
            foreach ($values as $item) {
                if (! is_string($item) && ! self::isSafeInteger($item)) {
                    $fail('each enum value must be a string or an integer');
                }
            }
            // new Set(values): 1 and "1" are two values.
            if (count(array_unique(array_map(fn ($item) => gettype($item).':'.$item, $values))) !== count($values)) {
                $fail('enum has a value two times');
            }

            return;
        }
        if (! array_key_exists('type', $entries)) {
            $key = array_key_first($entries);
            $fail($key === null ? 'a schema must have a type or an enum' : "a schema has no key \"{$key}\"");
        }
        $type = $entries['type'];
        $pair = is_array($type) && count($type) === 2 && ($type[1] ?? null) === 'null' && ($type[0] ?? null) !== 'null';
        $name = $pair ? $type[0] : $type;
        if (! in_array($name, self::TYPES, true)) {
            $fail('type must be one of '.implode(', ', self::TYPES).', or [<type>, "null"]');
        }
        if (is_array($type) && ! $pair) {
            $fail('type can be a list only as [<type>, "null"]');
        }
        foreach (array_keys($entries) as $key) {
            if ($key !== 'type' && ! in_array($key, self::KEYS[$name], true)) {
                $fail("a schema of type {$name} has no key \"{$key}\"");
            }
        }
        foreach (self::COUNTS as $key) {
            if (array_key_exists($key, $entries) && ! (self::isSafeInteger($entries[$key]) && $entries[$key] >= 0)) {
                $fail("{$key} must be an integer of 0 or more");
            }
        }
        foreach (['minimum', 'maximum'] as $key) {
            if (array_key_exists($key, $entries) && ! (is_int($entries[$key]) || is_float($entries[$key]))) {
                $fail("{$key} must be a number");
            }
        }
        foreach ([['minLength', 'maxLength'], ['minimum', 'maximum'], ['minItems', 'maxItems']] as [$low, $high]) {
            if (array_key_exists($low, $entries) && array_key_exists($high, $entries) && $entries[$low] > $entries[$high]) {
                $fail("{$low} must not be more than {$high}");
            }
        }
        if ($name === 'array') {
            if (! array_key_exists('items', $entries)) {
                $fail('an array schema must have items');
            }
            self::schema($entries['items'], "{$path}.items");
        }
        if ($name === 'object') {
            if (($entries['additionalProperties'] ?? null) !== false) {
                $fail('additionalProperties must be false');
            }
            $properties = $entries['properties'] ?? null;
            if (! $properties instanceof stdClass) {
                $fail('properties must be an object');
            }
            $required = $entries['required'] ?? null;
            if (! is_array($required)) {
                $fail('required must be a list');
            }
            foreach (get_object_vars($properties) as $key => $child) {
                if (! Names::isFunctionName((string) $key)) {
                    $fail("property \"{$key}\" must be in kebab case");
                }
                self::schema($child, "{$path}.properties.{$key}");
            }
            foreach ($required as $key) {
                if (! is_string($key) || ! property_exists($properties, $key)) {
                    $fail('required has "'.(is_scalar($key) ? $key : gettype($key)).'", not a property');
                }
            }
            if (count(array_unique($required)) !== count($required)) {
                $fail('required has a key two times');
            }
        }
    }

    /** Number.isSafeInteger: 2.0 is an integer, and true is not. */
    private static function isSafeInteger(mixed $value): bool
    {
        return (is_int($value) || (is_float($value) && is_finite($value) && floor($value) === $value))
            && abs($value) <= self::MAX_SAFE_INTEGER;
    }

    private static function fail(string $message): never
    {
        throw new InvalidArgumentException($message);
    }
}
