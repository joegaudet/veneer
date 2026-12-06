<?php

declare(strict_types=1);

namespace Veneer\Laravel;

use Illuminate\Contracts\Support\Arrayable;
use InvalidArgumentException;
use JsonException;
use JsonSerializable;
use stdClass;

/**
 * The JSON of JSON.stringify() in JavaScript. json_encode() does not write the same bytes: it
 * writes a float such as 1e21 as 1.0e+21, and it keeps the keys of an array in the order of PHP.
 * The state script and the island markup (Markup) must have the same bytes as @veneer-ts/ssr in
 * Node, so they use this class.
 *
 * - Strings: the escapes of JSON.stringify. `"` and `\` get a backslash, a control character
 *   gets \b, \t, \n, \f, \r or \u00XX (lower case), and each other character stays as it is (also
 *   `/`, U+007F, U+2028 and U+2029). A string must be UTF-8.
 * - Numbers: an int as it is. A float in the form of Number.prototype.toString(): 1.0 is 1, 1e21
 *   is 1e+21, -0.0 is 0. NAN and INF are not JSON.
 * - Arrays: a list (array_is_list) is a JSON array, also `[]`. Each other array is an object.
 *   An empty object is `new stdClass`.
 * - Objects: the keys that are array indexes ("0" to "4294967294") come first, in ascending
 *   order, then the other keys in their order. JavaScript gives each object this order
 *   (OrdinaryOwnPropertyKeys: https://tc39.es/ecma262/#sec-ordinaryownpropertykeys).
 * - Other values: a JsonSerializable object gives jsonSerialize(), an Arrayable object gives
 *   toArray(), and each other object gives what json_encode() gives (for example the value of a
 *   backed enum, or the public properties).
 *
 * An int beyond 2^53 has no exact value in JavaScript. This class writes it as it is.
 */
final class Json
{
    /** The flags of json_encode() for one string: no escape of "/", of Unicode or of U+2028/9. */
    private const STRING_FLAGS = JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE
        | JSON_UNESCAPED_LINE_TERMINATORS | JSON_THROW_ON_ERROR;

    /** The largest array index of JavaScript: 2^32 - 2. */
    private const LAST_INDEX = 4294967294;

    /**
     * The JSON text of the value, with the bytes of JSON.stringify() in JavaScript.
     *
     * @throws JsonException for a value that is not JSON: NAN, INF, a string that is not UTF-8,
     *                       an enum with no value or a resource
     */
    public static function stringify(mixed $value): string
    {
        return self::write(self::plain($value));
    }

    /**
     * The value as plain data: null, bools, ints, floats, strings, arrays and stdClass objects.
     * Each other object becomes plain data as the class docblock says.
     *
     * @throws JsonException for a value that is not JSON
     */
    public static function plain(mixed $value): mixed
    {
        return match (true) {
            $value === null, is_bool($value), is_int($value), is_string($value) => $value,
            is_float($value) => is_finite($value) ? $value : throw new JsonException('Inf and NaN cannot be JSON encoded'),
            is_array($value) => array_map(self::plain(...), $value),
            $value instanceof stdClass => (object) array_map(self::plain(...), get_object_vars($value)),
            $value instanceof JsonSerializable => self::plain($value->jsonSerialize()),
            $value instanceof Arrayable => self::plain($value->toArray()),
            is_object($value) => self::plain(json_decode(json_encode($value, JSON_THROW_ON_ERROR), false, 512, JSON_THROW_ON_ERROR)),
            default => throw new JsonException('the type '.get_debug_type($value).' is not JSON'),
        };
    }

    /**
     * The value as a JSON object: an array with keys, or a stdClass object. An empty array is an
     * empty stdClass object, so it is `{}` and not `[]`.
     *
     * @param  string  $what  the name of the value in the error, for example "the props of an island"
     *
     * @throws InvalidArgumentException when the value is not an object, for example a list
     * @throws JsonException for a value that is not JSON
     */
    public static function object(mixed $value, string $what): array|stdClass
    {
        $plain = self::plain($value);
        if ($plain === []) {
            return new stdClass;
        }
        if ($plain instanceof stdClass || (is_array($plain) && ! array_is_list($plain))) {
            return $plain;
        }

        throw new InvalidArgumentException(
            "{$what} must be a JSON object: an array with string keys, a stdClass or an Arrayable object, for example ['post' => \$post]. "
            .'The value is '.get_debug_type($plain).'.'
        );
    }

    private static function write(mixed $value): string
    {
        return match (true) {
            $value === null => 'null',
            $value === true => 'true',
            $value === false => 'false',
            is_int($value) => (string) $value,
            is_float($value) => self::number($value),
            is_string($value) => json_encode($value, self::STRING_FLAGS),
            is_array($value) && array_is_list($value) => '['.implode(',', array_map(self::write(...), $value)).']',
            is_array($value) => self::writeObject($value),
            default => self::writeObject(get_object_vars($value)),
        };
    }

    /** An object, with the keys in the order of JavaScript. */
    private static function writeObject(array $entries): string
    {
        $indexes = [];
        $names = [];
        foreach ($entries as $key => $item) {
            // PHP gives an int key for each string of an integer, such as "2" or "-1".
            if (is_int($key) && $key >= 0 && $key <= self::LAST_INDEX) {
                $indexes[$key] = $item;
            } else {
                $names[$key] = $item;
            }
        }
        ksort($indexes);
        $members = [];
        foreach ([$indexes, $names] as $group) {
            foreach ($group as $key => $item) {
                $members[] = self::write((string) $key).':'.self::write($item);
            }
        }

        return '{'.implode(',', $members).'}';
    }

    /**
     * A finite float in the form of Number::toString of JavaScript
     * (https://tc39.es/ecma262/#sec-numeric-types-number-tostring): the shortest digits that
     * give the same float, with no exponent from 1e-6 to below 1e21.
     */
    private static function number(float $value): string
    {
        // JSON.stringify(-0) is "0".
        if ($value === 0.0) {
            return '0';
        }
        // sprintf() rounds correctly, so the first precision that gives the float again gives
        // the shortest digits. 17 significant digits always give the float again.
        for ($precision = 0; $precision < 16; $precision++) {
            if ((float) sprintf("%.{$precision}e", $value) === $value) {
                break;
            }
        }
        [$mantissa, $exponent] = explode('e', sprintf("%.{$precision}e", $value));
        $sign = $value < 0 ? '-' : '';
        $digits = rtrim(str_replace(['-', '.'], '', $mantissa), '0');
        // The value is 0.DIGITS * 10^$point.
        $count = strlen($digits);
        $point = (int) $exponent + 1;

        if ($count <= $point && $point <= 21) {
            return $sign.$digits.str_repeat('0', $point - $count);
        }
        if ($point > 0 && $point <= 21) {
            return $sign.substr($digits, 0, $point).'.'.substr($digits, $point);
        }
        if ($point > -6 && $point <= 0) {
            return $sign.'0.'.str_repeat('0', -$point).$digits;
        }
        $power = $point - 1;
        $power = ($power < 0 ? '-' : '+').abs($power);

        return $sign.($count === 1 ? $digits : $digits[0].'.'.substr($digits, 1)).'e'.$power;
    }
}
