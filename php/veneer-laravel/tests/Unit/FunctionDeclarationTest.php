<?php

declare(strict_types=1);

// Veneer::function() and returns(): the errors of a declaration, and the result of a model.

use Illuminate\Contracts\Support\Arrayable;
use Veneer\Laravel\Facades\Veneer;
use Veneer\Laravel\Functions\FunctionResultError;
use Veneer\Laravel\Functions\Schema;
use Veneer\Laravel\Json;

it('refuses a bad declaration with the name of the function', function (Closure $declare, string $message) {
    expect($declare)->toThrow(InvalidArgumentException::class, $message);
})->with([
    'a name that is not in snake case' => [fn () => Veneer::function('createComment', [], fn () => null), '"createComment" is not a name in snake case'],
    'a name two times' => [fn () => Veneer::function('echo', [], fn () => null), 'the server function echo has a declaration two times'],
    'a rule of the args' => [fn () => Veneer::function('a', ['x' => 'email'], fn () => null), 'the args of the server function a: "x": the rule "email" cannot convert'],
    'a rule of the result' => [fn () => Veneer::function('b', [], fn () => null)->returns(['x' => 'url']), 'the result of the server function b: "x": the rule "url" cannot convert'],
]);

it('shapes a model or an Arrayable object with the keys of the result schema', function () {
    $model = new class implements Arrayable
    {
        public function toArray(): array
        {
            return ['user_id' => 7, 'secret' => 'x', 'tags' => []];
        }
    };
    $schema = ['type' => 'object', 'properties' => [
        'user-id' => ['type' => 'integer'],
        'tags' => ['type' => 'array', 'items' => ['type' => 'string']],
        'extra' => ['type' => ['object', 'null'], 'properties' => [], 'required' => [], 'additionalProperties' => false],
    ], 'required' => ['user-id'], 'additionalProperties' => false];

    expect(Json::stringify(Schema::shapeResult($schema, $model)))->toBe('{"tags":[],"user-id":7}')
        ->and(fn () => Schema::shapeResult($schema, ['tags' => 'a']))
        ->toThrow(FunctionResultError::class, 'the value does not match the result schema: tags, user-id');
});
