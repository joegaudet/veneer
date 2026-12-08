<?php

declare(strict_types=1);

namespace Veneer\Laravel\Functions;

use JsonException;
use stdClass;
use Veneer\Laravel\Json;

/**
 * The schema check of a call and the shape of a result: a port of parseFunctionBody(),
 * checkFunctionArgs(), renameKeys(), shapeResult() and manifestJson() of
 * packages/ssr/src/functions.ts, with the same messages and the same order of the fields.
 *
 * A JSON value is null, a bool, an int, a float, a string, a list (an array) or an object (a
 * stdClass), as json_decode($text, false) gives it. So `{}` and `[]` stay different.
 */
final class Schema
{
    /** The largest body of a call, in bytes. A larger body gets 413. */
    public const MAX_BODY_BYTES = 65536;

    /** The most levels of nesting in the body of a call. The body object is level 1. */
    public const MAX_DEPTH = 32;

    private const MAX_SAFE_INTEGER = 9007199254740991;

    private const NOUNS = [
        'string' => 'a string',
        'integer' => 'an integer',
        'number' => 'a number',
        'boolean' => 'true or false',
        'null' => 'null',
        'array' => 'a list',
        'object' => 'an object',
    ];

    /**
     * The args of the text of a call body: JSON in UTF-8, MAX_DEPTH levels or fewer, an object
     * with only the key `args`, and `args` an object. Null for each other body (the answer is 400).
     */
    public static function parseBody(string $text): ?stdClass
    {
        // TextDecoder of the reference host removes a byte order mark.
        if (str_starts_with($text, "\u{FEFF}")) {
            $text = substr($text, 3);
        }
        if (! mb_check_encoding($text, 'UTF-8')) {
            return null;
        }
        try {
            // The depth of json_decode() counts one more than the levels of the body.
            $body = json_decode($text, false, self::MAX_DEPTH + 1, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            return null;
        }
        if (! $body instanceof stdClass || array_keys(get_object_vars($body)) !== ['args'] || ! $body->args instanceof stdClass) {
            return null;
        }

        return $body->args;
    }

    /**
     * Checks the args of a call against the args schema of the function. It gives the checked
     * args, with only the declared keys, and null; or null and the messages of each bad field
     * (the answer is 422).
     *
     * @return array{0: ?stdClass, 1: ?stdClass}
     */
    public static function checkArgs(array $schema, stdClass $args): array
    {
        // A stdClass and not an array: a field "0" must stay a key of an object in the JSON.
        $fields = new stdClass;
        $value = self::check($schema, $args, '', $fields);

        return get_object_vars($fields) === [] ? [$value, null] : [null, $fields];
    }

    /** The checked args as PHP gets them: arrays with the keys in snake case. */
    public static function toHost(array $schema, mixed $value): mixed
    {
        if (is_array($value)) {
            return isset($schema['items']) ? array_map(fn (mixed $item) => self::toHost($schema['items'], $item), $value) : $value;
        }
        if (! $value instanceof stdClass || ! isset($schema['properties'])) {
            return $value;
        }
        $out = [];
        foreach ($schema['properties'] as $key => $child) {
            if (property_exists($value, $key)) {
                $out[Names::kebabToSnake($key)] = self::toHost($child, $value->{$key});
            }
        }

        return $out;
    }

    /**
     * The value that a function returned, as the wire sends it: the keys in kebab case, and only
     * the keys that the result schema declares. A model, an Arrayable or a JsonSerializable
     * object gives its data (Json::plain()).
     *
     * @throws FunctionResultError when the value does not match the schema (the answer is 500)
     * @throws JsonException for a value that is not JSON
     */
    public static function shapeResult(array $schema, mixed $value): mixed
    {
        $fields = new stdClass;
        $shaped = self::check($schema, self::fromHost($schema, Json::plain($value)), '', $fields);
        if (get_object_vars($fields) !== []) {
            throw new FunctionResultError('the value does not match the result schema: '.implode(', ', array_keys(get_object_vars($fields))));
        }

        return $shaped;
    }

    /**
     * The bytes of a manifest file: the keys of each object in sorted order, `required` sorted,
     * the functions in the order of their names, two spaces for each level and a newline at the
     * end. They are the bytes of manifestJson() in Node.
     *
     * @param  list<ServerFunction>  $functions
     */
    public static function manifestJson(array $functions): string
    {
        usort($functions, fn (ServerFunction $a, ServerFunction $b) => strcmp($a->name, $b->name));
        $list = array_map(fn (ServerFunction $function) => [
            'name' => $function->name,
            'runtime' => $function->runtime,
            'args' => $function->args,
            'result' => $function->result,
        ], $functions);

        return self::pretty(['version' => 1, 'functions' => $list], '', '')."\n";
    }

    /** JSON.stringify(canonical(value), null, 2). */
    private static function pretty(mixed $value, string $key, string $indent): string
    {
        $inner = $indent.'  ';
        $object = $value instanceof stdClass || (is_array($value) && ($key === 'properties' || ! array_is_list($value)));
        if (! is_array($value) && ! $object) {
            return Json::stringify($value);
        }
        $entries = (array) $value;
        if ($entries === []) {
            return $object ? '{}' : '[]';
        }
        if ($object) {
            ksort($entries, SORT_STRING);
            $lines = array_map(fn ($name) => $inner.Json::stringify((string) $name).': '.self::pretty($entries[$name], (string) $name, $inner), array_keys($entries));

            return "{\n".implode(",\n", $lines)."\n{$indent}}";
        }
        if ($key === 'required') {
            sort($entries, SORT_STRING);
        }
        $lines = array_map(fn ($item) => $inner.self::pretty($item, '', $inner), $entries);

        return "[\n".implode(",\n", $lines)."\n{$indent}]";
    }

    /**
     * Copies a value of PHP and gives each declared key the name of the wire. A key that the
     * schema does not declare is not copied. An array with keys, or [], is an object for an
     * object schema. A value that does not have the form of the schema is copied as it is.
     */
    private static function fromHost(array $schema, mixed $value): mixed
    {
        $isObject = $value instanceof stdClass || (is_array($value) && ($value === [] || ! array_is_list($value)));
        if (isset($schema['properties']) && $isObject) {
            $entries = (array) $value;
            $out = new stdClass;
            foreach ($schema['properties'] as $key => $child) {
                $from = Names::kebabToSnake($key);
                if (array_key_exists($from, $entries)) {
                    $out->{$key} = self::fromHost($child, $entries[$from]);
                }
            }

            return $out;
        }
        if (isset($schema['items']) && is_array($value) && array_is_list($value)) {
            return array_map(fn (mixed $item) => self::fromHost($schema['items'], $item), $value);
        }

        return $value;
    }

    /**
     * Checks a value against a schema, adds a message for each bad field to $fields, and gives a
     * new value. The order of the fields: the properties of an object in sorted order (depth
     * first), then the keys that the schema does not declare, in the order of the value. A value
     * that fails its own check gets one message, and its children are not checked.
     */
    private static function check(array $schema, mixed $value, string $path, stdClass $fields): mixed
    {
        $message = self::ownError($schema, $value);
        if ($message !== null) {
            $fields->{$path} = [$message];

            return null;
        }
        if ($value === null || ! array_key_exists('type', $schema)) {
            return $value;
        }
        if (is_array($value) && isset($schema['items'])) {
            $out = [];
            foreach ($value as $index => $item) {
                $out[] = self::check($schema['items'], $item, self::join($path, (string) $index), $fields);
            }

            return $out;
        }
        if ($value instanceof stdClass && isset($schema['properties'])) {
            $entries = get_object_vars($value);
            $keys = array_map('strval', array_keys($schema['properties']));
            sort($keys, SORT_STRING);
            $out = new stdClass;
            foreach ($keys as $key) {
                if (array_key_exists($key, $entries)) {
                    $out->{$key} = self::check($schema['properties'][$key], $entries[$key], self::join($path, $key), $fields);
                } elseif (in_array($key, $schema['required'], true)) {
                    $fields->{self::join($path, $key)} = ['is required'];
                }
            }
            foreach (array_keys($entries) as $key) {
                if (! array_key_exists((string) $key, $schema['properties'])) {
                    $fields->{self::join($path, (string) $key)} = ['is not allowed'];
                }
            }

            return $out;
        }

        return $value;
    }

    private static function join(string $path, string $key): string
    {
        return $path === '' ? $key : "{$path}.{$key}";
    }

    /** The first message for a value, or null. It does not look into the children. */
    private static function ownError(array $schema, mixed $value): ?string
    {
        if (array_key_exists('enum', $schema)) {
            foreach ($schema['enum'] as $item) {
                // Array.prototype.includes: 2.0 is the integer 2.
                if ($item === $value || (is_int($item) && is_float($value) && $value === (float) $item)) {
                    return null;
                }
            }

            return 'must be one of '.implode(', ', array_map(Json::stringify(...), $schema['enum']));
        }
        $nullable = is_array($schema['type']);
        $type = $nullable ? $schema['type'][0] : $schema['type'];
        if ($nullable && $value === null) {
            return null;
        }
        if (! self::hasType($type, $value)) {
            return 'must be '.self::NOUNS[$type].($nullable ? ' or null' : '');
        }
        if ($type === 'string' || $type === 'array') {
            // The length of a string counts code points, as [...string].length in JavaScript.
            $size = $type === 'string' ? mb_strlen($value, 'UTF-8') : count($value);
            $noun = $type === 'string' ? 'character' : 'item';
            [$low, $high] = $type === 'string' ? ['minLength', 'maxLength'] : ['minItems', 'maxItems'];
            if (isset($schema[$low]) && $size < $schema[$low]) {
                return 'must have '.self::count($schema[$low], $noun).' or more';
            }
            if (isset($schema[$high]) && $size > $schema[$high]) {
                return 'must have '.self::count($schema[$high], $noun).' or fewer';
            }
        }
        if ($type === 'integer' || $type === 'number') {
            if (isset($schema['minimum']) && $value < $schema['minimum']) {
                return 'must be '.Json::stringify($schema['minimum']).' or more';
            }
            if (isset($schema['maximum']) && $value > $schema['maximum']) {
                return 'must be '.Json::stringify($schema['maximum']).' or less';
            }
        }

        return null;
    }

    private static function count(int $n, string $noun): string
    {
        return "{$n} {$noun}".($n === 1 ? '' : 's');
    }

    private static function hasType(string $type, mixed $value): bool
    {
        return match ($type) {
            'string' => is_string($value),
            // Number.isSafeInteger: 2.0 is an integer, and true is not.
            'integer' => (is_int($value) || (is_float($value) && is_finite($value) && floor($value) === $value))
                && abs($value) <= self::MAX_SAFE_INTEGER,
            'number' => is_int($value) || (is_float($value) && is_finite($value)),
            'boolean' => is_bool($value),
            'null' => $value === null,
            'array' => is_array($value) && array_is_list($value),
            'object' => $value instanceof stdClass,
        };
    }
}
