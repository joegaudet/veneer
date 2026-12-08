<?php

declare(strict_types=1);

namespace Veneer\Laravel\Functions;

use JsonException;
use stdClass;
use Veneer\Laravel\Json;

/**
 * The form post of a server form: a port of parseFormBody(), formArgs(), formValues(),
 * returnPath(), formCookie(), parseFormState() and readFormCookie() of
 * packages/ssr/src/functions.ts, with the same bytes. The fixture
 * packages/ssr/tests/fixtures/form-calls.json is the reference.
 *
 * A form body is a list of fields, [name, text], in their order. The args and the values are
 * stdClass objects, so `{}` stays an object in the JSON.
 */
final class Form
{
    /** The content type of a form post. A parameter, such as charset=UTF-8, is permitted. */
    public const CONTENT_TYPE = 'application/x-www-form-urlencoded';

    /** The name of the cookie of a failed form post on HTTP. */
    public const COOKIE = 'veneer-form';

    /** The name of the cookie on HTTPS. A __Host- cookie has Secure, Path=/ and no Domain, so a subdomain cannot set it. */
    public const SECURE_COOKIE = '__Host-veneer-form';

    /** The attributes of the cookie on HTTP. On HTTPS, "; Secure" follows them. */
    private const ATTRIBUTES = 'Path=/; Max-Age=60; SameSite=Lax; HttpOnly';

    /** The prefix of an args or values key for a field name that starts with a NUL byte (see masked()). */
    private const NUL_MASK = "\xFF";

    /** A password field, by the last dot-separated part of its name: its text is not in `values`. */
    private const PASSWORD = '/(?:^|-)password(?:-|$)/';

    /** The most bytes of the JSON of the cookie with the values. Above it, the values are left out. */
    public const MAX_COOKIE_JSON_BYTES = 3000;

    private const KINDS = ['invalid', 'forbidden', 'not-found', 'failed'];

    private const INTEGER = '/\A-?(0|[1-9][0-9]*)\z/';

    /** The most characters of an integer text, with the sign. A longer text stays text. */
    private const MAX_INTEGER_LENGTH = 17;

    private const NUMBER = '/\A-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?\z/';

    /**
     * The fields of a form body (https://url.spec.whatwg.org/#urlencoded-parsing): split at "&",
     * skip an empty part, split at the first "=", "+" is a space, then the percent escapes. Null
     * (the answer is 400) for bad UTF-8, also after the escapes, and for a "%" that is not an
     * escape. PHP's own parse (parse_str, $_POST) changes "." in a name to "_" and keeps only the
     * last of repeated fields, so the adapter does not use it.
     *
     * @return list<array{0: string, 1: string}>|null
     */
    public static function parseBody(string $body): ?array
    {
        // TextDecoder of the reference host removes a byte order mark.
        if (str_starts_with($body, "\u{FEFF}")) {
            $body = substr($body, 3);
        }
        if (! mb_check_encoding($body, 'UTF-8')) {
            return null;
        }
        $fields = [];
        foreach (explode('&', $body) as $part) {
            if ($part === '') {
                continue;
            }
            [$name, $text] = str_contains($part, '=') ? explode('=', $part, 2) : [$part, ''];
            $name = self::decode($name);
            $text = self::decode($text);
            if ($name === null || $text === null) {
                return null;
            }
            $fields[] = [$name, $text];
        }

        return $fields;
    }

    /** decodeURIComponent() after "+" to space: null on a bad escape or on bad UTF-8. */
    private static function decode(string $raw): ?string
    {
        if (preg_match('/%(?![0-9A-Fa-f]{2})/', $raw) === 1) {
            return null;
        }
        $text = rawurldecode(str_replace('+', ' ', $raw));

        return mb_check_encoding($text, 'UTF-8') ? $text : null;
    }

    /**
     * The args of a form post, for Schema::checkArgs(). It drops the `_veneer_` fields and the
     * CSRF field. A name is a kebab key path (`author.name`); an unknown name is a key of the
     * args with its full name and its last text, so the check says "is not allowed". A list gets
     * each text of its repeated fields; each other key gets the last text. A boolean key that is
     * not in the form is false, in each object that the form has.
     *
     * @param  list<array{0: string, 1: string}>  $fields
     */
    public static function args(array $schema, array $fields, ?string $csrfField = null): stdClass
    {
        /** @var array<string, list<string>> $texts PHP makes a key such as "1" an int: cast it back */
        $texts = [];
        foreach ($fields as [$name, $text]) {
            if (! self::dropped($name, $csrfField)) {
                $texts[$name][] = $text;
            }
        }
        $args = new stdClass;
        foreach ($texts as $name => $all) {
            $name = (string) $name;
            $found = self::fieldSchema($schema, $name);
            $object = $found === null ? null : self::parentOf($args, $found['keys']);
            $key = $found === null ? '' : $found['keys'][count($found['keys']) - 1];
            // An unknown name, a path through a text (author=x&author.name=y), or a key that an
            // earlier field set.
            if ($object === null || property_exists($object, $key)) {
                $args->{self::masked($name)} = $all[count($all) - 1];

                continue;
            }
            $leaf = $found['leaf'];
            if (array_key_exists('items', $leaf)) {
                $object->{$key} = array_map(fn (string $text) => self::fromText($leaf['items'], $text), $all);

                continue;
            }
            $text = $all[count($all) - 1];
            $value = self::fromText($leaf, $text);
            if ($text === '' && $value !== null && $found['optional']) {
                continue;
            }
            $object->{$key} = $value;
        }
        self::uncheckedBoxes($schema, $args);

        return $args;
    }

    /**
     * The texts of a form post for the `values` of the cookie, by field name: a list of texts for
     * a list of the schema, else the last text. It drops the `_veneer_` fields, the CSRF field and
     * each password field. Give the result to unmasked() before the JSON.
     *
     * @param  list<array{0: string, 1: string}>  $fields
     */
    public static function values(array $schema, array $fields, ?string $csrfField = null): stdClass
    {
        $values = new stdClass;
        foreach ($fields as [$name, $text]) {
            if (self::dropped($name, $csrfField) || preg_match(self::PASSWORD, substr((string) strrchr(".{$name}", '.'), 1)) === 1) {
                continue;
            }
            $leaf = self::fieldSchema($schema, $name)['leaf'] ?? null;
            $name = self::masked($name);
            if ($leaf === null || ! array_key_exists('items', $leaf)) {
                $values->{$name} = $text;
            } elseif (is_array($values->{$name} ?? null)) {
                $values->{$name}[] = $text;
            } else {
                $values->{$name} = [$text];
            }
        }

        return $values;
    }

    /**
     * PHP cannot have an object property that starts with a NUL byte, so args() and values() put
     * NUL_MASK before such a name. parseBody() refuses bad UTF-8, so a real name never starts with it.
     */
    private static function masked(string $name): string
    {
        return str_starts_with($name, "\0") ? self::NUL_MASK.$name : $name;
    }

    /**
     * The object for the JSON, with the true name of each masked key (see masked()): the same
     * object when it has no masked key, else an array with the keys in the same order.
     */
    public static function unmasked(stdClass $object): array|stdClass
    {
        $entries = get_object_vars($object);
        $masked = array_filter(array_keys($entries), fn (int|string $key) => str_starts_with((string) $key, self::NUL_MASK));
        if ($masked === []) {
            return $object;
        }
        $out = [];
        foreach ($entries as $key => $item) {
            $out[str_starts_with((string) $key, self::NUL_MASK) ? substr((string) $key, strlen(self::NUL_MASK)) : $key] = $item;
        }

        return $out;
    }

    /**
     * The URL of the 303 of a form post, from the `_veneer_return` field: a path on this site in
     * printable ASCII ("/" then not "/" or "\", no space, no control character), else "/".
     */
    public static function returnPath(?string $text): string
    {
        return $text !== null && preg_match('/\A\/(?![\/\\\\])[\x21-\x7e]*\z/', $text) === 1 ? $text : '/';
    }

    /** The last text of a field, or null. */
    public static function last(array $fields, string $name): ?string
    {
        $text = null;
        foreach ($fields as [$field, $value]) {
            if ($field === $name) {
                $text = $value;
            }
        }

        return $text;
    }

    /**
     * The Set-Cookie value of a failed form post: the JSON of the state (name, error, values) in
     * base64url with no padding, then the attributes. On HTTPS, the name is __Host-veneer-form and
     * the attributes end in "; Secure". When the JSON has more than 3000 bytes, it leaves out the values.
     *
     * @param  array{kind: string, fields?: array|stdClass}  $error
     */
    public static function cookie(string $name, array $error, stdClass $values, bool $secure): string
    {
        $json = Json::stringify(['name' => $name, 'error' => $error, 'values' => self::unmasked($values)]);
        if (strlen($json) > self::MAX_COOKIE_JSON_BYTES) {
            $json = Json::stringify(['name' => $name, 'error' => $error]);
        }
        $value = rtrim(strtr(base64_encode($json), '+/', '-_'), '=');

        return self::cookieName($secure)."={$value}; ".self::ATTRIBUTES.($secure ? '; Secure' : '');
    }

    /** The Set-Cookie value that deletes the cookie of the scheme. */
    public static function deleteCookie(bool $secure): string
    {
        return self::cookieName($secure).'=; Path=/; Max-Age=0; SameSite=Lax; HttpOnly'.($secure ? '; Secure' : '');
    }

    /** The name of the cookie: __Host-veneer-form on HTTPS, else veneer-form. */
    public static function cookieName(bool $secure): string
    {
        return $secure ? self::SECURE_COOKIE : self::COOKIE;
    }

    /**
     * The form state of the first cookie of the scheme (cookieName()) of a Cookie header, or null
     * when there is none or its value is bad. It ignores the cookie of the other scheme. The cookie
     * comes from the client, so the check is as strict as the check of a render request: base64url
     * with no padding, UTF-8, JSON, parseState().
     */
    public static function readCookie(?string $header, bool $secure): ?stdClass
    {
        foreach (explode(';', (string) $header) as $part) {
            $at = strpos($part, '=');
            if ($at === false || trim(substr($part, 0, $at)) !== self::cookieName($secure)) {
                continue;
            }
            $value = trim(substr($part, $at + 1));
            if (preg_match('/\A[A-Za-z0-9_-]+\z/', $value) !== 1 || strlen($value) % 4 === 1) {
                return null;
            }
            $json = base64_decode(strtr($value, '-_', '+/'), true);
            if ($json === false || ! mb_check_encoding($json, 'UTF-8')) {
                return null;
            }
            try {
                return self::parseState(json_decode($json, false, 512, JSON_THROW_ON_ERROR));
            } catch (JsonException) {
                return null;
            }
        }

        return null;
    }

    /** True when a Cookie header has the cookie of the scheme (cookieName()), also with a bad value. */
    public static function hasCookie(?string $header, bool $secure): bool
    {
        return preg_match('/(?:\A|;)\s*'.preg_quote(self::cookieName($secure), '/').'\s*=/', (string) $header) === 1;
    }

    /**
     * A form state: an object with only `name` (kebab case), `error` (a `kind` of the contract,
     * and `fields` for `invalid` only: lists of texts) and the optional `values` (texts, or lists
     * of texts). Null for each other value. It gives a new object with the keys in this order.
     */
    public static function parseState(mixed $value): ?stdClass
    {
        if (! $value instanceof stdClass || array_diff(array_keys(get_object_vars($value)), ['name', 'error', 'values']) !== []) {
            return null;
        }
        $error = $value->error ?? null;
        if (! Names::isFunctionName($value->name ?? null) || ! $error instanceof stdClass
            || ! in_array($error->kind ?? null, self::KINDS, true)
            || array_diff(array_keys(get_object_vars($error)), ['kind', 'fields']) !== []) {
            return null;
        }
        $hasFields = property_exists($error, 'fields');
        if ($hasFields && ($error->kind !== 'invalid' || ! $error->fields instanceof stdClass
            || ! self::all($error->fields, fn (mixed $list) => self::isTexts($list)))) {
            return null;
        }
        $hasValues = property_exists($value, 'values');
        if ($hasValues && (! $value->values instanceof stdClass
            || ! self::all($value->values, fn (mixed $item) => is_string($item) || self::isTexts($item)))) {
            return null;
        }
        $state = new stdClass;
        $state->name = $value->name;
        $state->error = (object) ($hasFields ? ['kind' => $error->kind, 'fields' => $error->fields] : ['kind' => $error->kind]);
        if ($hasValues) {
            $state->values = $value->values;
        }

        return $state;
    }

    private static function all(stdClass $object, callable $test): bool
    {
        foreach (get_object_vars($object) as $item) {
            if (! $test($item)) {
                return false;
            }
        }

        return true;
    }

    private static function isTexts(mixed $value): bool
    {
        return is_array($value) && array_is_list($value) && count(array_filter($value, 'is_string')) === count($value);
    }

    private static function dropped(string $name, ?string $csrfField): bool
    {
        return str_starts_with($name, '_veneer_') || $name === $csrfField;
    }

    /**
     * The schema of a field name: each part of the path must be a declared property of an object.
     *
     * @return array{keys: list<string>, leaf: array, optional: bool}|null
     */
    private static function fieldSchema(array $schema, string $name): ?array
    {
        $keys = explode('.', $name);
        $node = $schema;
        $optional = false;
        foreach ($keys as $key) {
            if (! array_key_exists('properties', $node) || ! array_key_exists($key, $node['properties'])) {
                return null;
            }
            $optional = ! in_array($key, $node['required'], true);
            $node = $node['properties'][$key];
        }

        return ['keys' => $keys, 'leaf' => $node, 'optional' => $optional];
    }

    /** The object of the last key of a declared path, made when it is not there; null through a text. */
    private static function parentOf(stdClass $args, array $keys): ?stdClass
    {
        $object = $args;
        foreach (array_slice($keys, 0, -1) as $key) {
            if (! property_exists($object, $key)) {
                $object->{$key} = new stdClass;
            }
            $object = $object->{$key};
            if (! $object instanceof stdClass) {
                return null;
            }
        }

        return $object;
    }

    /** The value of the text of one field for its schema. A text that does not convert stays text. */
    private static function fromText(array $schema, string $text): mixed
    {
        if (array_key_exists('enum', $schema)) {
            foreach ($schema['enum'] as $item) {
                if ((is_int($item) || is_float($item)) && Json::stringify($item) === $text) {
                    return $item;
                }
            }

            return $text;
        }
        $nullable = is_array($schema['type']);
        $type = $nullable ? $schema['type'][0] : $schema['type'];
        if ($text === '' && ($nullable || $type === 'null')) {
            return null;
        }

        // json_decode() gives a float for an integer beyond PHP_INT_MAX, as Number() does in JavaScript.
        return match ($type) {
            'integer' => strlen($text) <= self::MAX_INTEGER_LENGTH && preg_match(self::INTEGER, $text) === 1 ? json_decode($text) : $text,
            'number' => preg_match(self::NUMBER, $text) === 1 ? json_decode($text) : $text,
            'boolean' => match ($text) {
                'true', 'on' => true,
                'false' => false,
                default => $text,
            },
            default => $text,
        };
    }

    /** Gives false to each boolean key that is not there, in each object of the form. */
    private static function uncheckedBoxes(array $schema, mixed $value): void
    {
        if (! array_key_exists('properties', $schema) || ! $value instanceof stdClass) {
            return;
        }
        foreach ($schema['properties'] as $key => $child) {
            $key = (string) $key;
            if (! property_exists($value, $key)) {
                $type = $child['type'] ?? null;
                if ((is_array($type) ? $type[0] : $type) === 'boolean') {
                    $value->{$key} = false;
                }
            } else {
                self::uncheckedBoxes($child, $value->{$key});
            }
        }
    }
}
