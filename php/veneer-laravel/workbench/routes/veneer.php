<?php

declare(strict_types=1);

// The six functions of the shared fixtures of @veneer-ts/ssr
// (packages/ssr/tests/fixtures/function-calls.json, its key "functions"), as a Laravel app
// declares them. The config "veneer.functions.routes" of the tests points to this file.

use Illuminate\Http\Request;
use Veneer\Laravel\Facades\Veneer;

$echo = [
    'text' => 'required|string',
    'tags' => 'required|array|max:3',
    'tags.*' => 'string|min:1',
    'flag' => 'required|boolean',
    'ratio' => 'required|numeric',
    'color' => 'required|in:red,green,blue',
    'count' => 'integer|min:0|max:10',
    'note' => 'nullable|string|max:20',
    'author' => 'required|array',
    'author.user_id' => 'integer',
    'author.name' => 'required|string',
];

Veneer::function('bad_result', [], fn () => 'three')->returns('integer');

Veneer::function('create_comment', [
    'post_id' => 'required|integer|min:1',
    'body' => 'required|string|min:1|max:2000',
], function (Request $request, array $args) {
    Veneer::refresh();

    return ['id' => 3, 'body' => $args['body']];
})->returns([
    'id' => 'required|integer',
    'body' => 'required|string',
]);

Veneer::function('echo', $echo, fn (Request $request, array $args) => $args)->returns($echo);

Veneer::function('fail', [], fn () => throw new RuntimeException('secret: the password is hunter2'));

Veneer::function('leak', [], fn () => ['id' => 1, 'password_digest' => 'secret'])->returns(['id' => 'required|integer']);

Veneer::function('nothing', [], fn () => null);
