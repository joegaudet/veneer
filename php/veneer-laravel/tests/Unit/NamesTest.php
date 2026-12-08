<?php

declare(strict_types=1);

// The names of functions and keys: kebab case on the wire, snake case in PHP. The cases are the
// shared cases of @veneer-ts/ssr (packages/ssr/tests/fixtures/function-names.json).

use Veneer\Laravel\Functions\Names;

it('converts each valid name in each direction', function () {
    foreach (sharedFixture('function-names.json')->valid as $case) {
        expect(Names::kebabToSnake($case->kebab))->toBe($case->snake)
            ->and(Names::snakeToKebab($case->snake))->toBe($case->kebab)
            ->and(Names::isFunctionName($case->kebab))->toBeTrue();
    }
});

it('refuses a name that is not in kebab case', function (string $name) {
    expect(Names::isFunctionName($name))->toBeFalse()
        ->and(fn () => Names::kebabToSnake($name))->toThrow(InvalidArgumentException::class, 'is not a name in kebab case');
})->with(fn () => [...sharedFixture('function-names.json')->invalidKebab, "a\n"]);

it('refuses a name that is not in snake case', function (string $name) {
    expect(fn () => Names::snakeToKebab($name))->toThrow(InvalidArgumentException::class, 'is not a name in snake case');
})->with(fn () => [...sharedFixture('function-names.json')->invalidSnake, "a\n"]);
