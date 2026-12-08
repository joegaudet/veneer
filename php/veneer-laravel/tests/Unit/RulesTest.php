<?php

declare(strict_types=1);

// Rules::schema(): the Laravel rules of a function as a JSON Schema of the manifest subset.

use Veneer\Laravel\Functions\Rules;

it('converts the rules of the guide', function (array|string $rules, array $schema) {
    expect(Rules::schema($rules))->toEqual($schema);
})->with([
    'an object with each type' => [[
        'post_id' => 'required|integer|min:1',
        'body' => ['required', 'string', 'min:1', 'max:2000'],
        'ratio' => 'numeric|min:0.5|max:2',
        'flag' => 'boolean',
    ], ['type' => 'object', 'properties' => [
        'post-id' => ['type' => 'integer', 'minimum' => 1],
        'body' => ['type' => 'string', 'minLength' => 1, 'maxLength' => 2000],
        'ratio' => ['type' => 'number', 'minimum' => 0.5, 'maximum' => 2],
        'flag' => ['type' => 'boolean'],
    ], 'required' => ['post-id', 'body'], 'additionalProperties' => false]],
    'nullable, in, a list and a nested object' => [[
        'note' => 'nullable|string|max:20',
        'color' => 'required|in:red,"a,b"',
        'level' => 'integer|in:1,2',
        'tags' => 'required|array|min:1|max:3',
        'tags.*' => 'string|min:1',
        'author' => 'nullable|array',
        'author.user_id' => 'required|integer',
    ], ['type' => 'object', 'properties' => [
        'note' => ['type' => ['string', 'null'], 'maxLength' => 20],
        'color' => ['enum' => ['red', 'a,b']],
        'level' => ['enum' => [1, 2]],
        'tags' => ['type' => 'array', 'items' => ['type' => 'string', 'minLength' => 1], 'minItems' => 1, 'maxItems' => 3],
        'author' => ['type' => ['object', 'null'], 'properties' => [
            'user-id' => ['type' => 'integer'],
        ], 'required' => ['user-id'], 'additionalProperties' => false],
    ], 'required' => ['color', 'tags'], 'additionalProperties' => false]],
    'a list of objects' => [[
        'items' => 'array',
        'items.*' => 'array',
        'items.*.name' => 'required|string',
    ], ['type' => 'object', 'properties' => [
        'items' => ['type' => 'array', 'items' => ['type' => 'object', 'properties' => [
            'name' => ['type' => 'string'],
        ], 'required' => ['name'], 'additionalProperties' => false]],
    ], 'required' => [], 'additionalProperties' => false]],
    'no rules' => [[], ['type' => 'object', 'properties' => [], 'required' => [], 'additionalProperties' => false]],
    'one value' => ['required|integer', ['type' => 'integer']],
    'one value that can be null' => [['nullable', 'string'], ['type' => ['string', 'null']]],
]);

it('refuses rules that cannot convert, with the key and the rule', function (array|string $rules, string $message) {
    expect(fn () => Rules::schema($rules))->toThrow(InvalidArgumentException::class, $message);
})->with([
    'an unknown rule' => [['email' => 'required|email'], '"email": the rule "email" cannot convert to the JSON Schema of the manifest'],
    'a rule with an argument it does not take' => [['a' => 'required|exists:users,id'], '"a": the rule "exists" cannot convert'],
    'a rule object' => [['a' => ['required', new stdClass]], '"a": each rule must be a string'],
    'no type' => [['a' => 'required'], '"a" needs one type rule: string, integer, numeric, boolean or array'],
    'two types' => [['a' => 'string|integer'], '"a" needs one type rule'],
    'a key that is not in snake case' => [['postId' => 'integer'], '"postId" is not a name in snake case'],
    'a key with no rule for its parent' => [['author.name' => 'string'], '"author" has no rules. Add a rule for it, for example \'array\''],
    'an array with no keys and no items' => [['a' => 'array'], '"a": an array needs rules for its keys (a.key) or its items (a.*)'],
    'an array with keys and items' => [['a' => 'array', 'a.*' => 'string', 'a.b' => 'string'], '"a": an array needs rules for its keys (a.key) or its items (a.*)'],
    'a key of a string' => [['a' => 'string', 'a.b' => 'string'], '"a.b": "a" is not an array'],
    'min of a boolean' => [['a' => 'boolean|min:1'], '"a": the rule "min" does not apply to boolean'],
    'max of an object' => [['a' => 'array|max:1', 'a.b' => 'string'], '"a": the rule "max" does not apply to an object'],
    'a length that is not an integer' => [['a' => 'string|min:1.5'], '"a": min must be an integer of 0 or more'],
    'a bound that is not a number' => [['a' => 'integer|min:x'], '"a": min must be a number'],
    'min more than max' => [['a' => 'string|min:3|max:2'], '"a": min must not be more than max'],
    'in with nullable' => [['a' => 'nullable|in:x'], '"a": an enum (in) cannot be nullable'],
    'in with min' => [['a' => 'in:x|max:3'], '"a": an enum (in) cannot have min or max'],
    'in of a boolean' => [['a' => 'boolean|in:1'], '"a": in needs the type string or integer'],
    'in of integers that are not integers' => [['a' => 'integer|in:1,x'], '"a": each value of in must be an integer'],
    'in with a value two times' => [['a' => 'in:x,x'], '"a": in has a value two times'],
    'a key with no name' => [['a..b' => 'string'], '"a..b" is not a name in snake case'],
]);
