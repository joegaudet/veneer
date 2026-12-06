<?php

declare(strict_types=1);

// The state script and the markup of an island: byte-identical to stateScript() and
// islandMarkup() of @veneer-ts/ssr. The cases with the expected bytes from Node are in
// tests/Fixtures/state-scripts.php and tests/Fixtures/island-markup.php.

use Illuminate\Contracts\Support\Arrayable;
use Illuminate\Support\HtmlString;
use Veneer\Laravel\Markup;

it('writes the bytes of stateScript() of @veneer-ts/ssr', function (array|object $state, string $script) {
    expect(Markup::stateScript($state)->toHtml())->toBe($script);
})->with(fixtureCases('state-scripts', ['state', 'script']));

it('writes the bytes of islandMarkup() of @veneer-ts/ssr', function (string $name, array|object $props, string $body, string $markup) {
    expect(Markup::island($name, $props, $body)->toHtml())->toBe($markup);
})->with(fixtureCases('island-markup', ['name', 'props', 'body', 'markup']));

it('writes the bytes of the shared cases of islandMarkup() in @veneer-ts/ssr', function (string $name, object $props, string $body, string $markup) {
    expect(Markup::island($name, $props, $body)->toHtml())->toBe($markup);
})->with(sharedIslandCases());

it('gives HTML that Blade does not escape', function () {
    expect(Markup::stateScript(['url' => '/', 'props' => []]))->toBeInstanceOf(HtmlString::class)
        ->and(Markup::island('PostCard', [], ''))->toBeInstanceOf(HtmlString::class);
});

it('uses the id that the veneer service of @veneer-ts/ember reads', function () {
    expect(Markup::STATE_ID)->toBe('veneer-state');
});

it('writes empty props as an object', function () {
    $script = '<script type="application/json" id="veneer-state">{"url":"/","props":{}}</script>';

    expect(Markup::stateScript(['url' => '/', 'props' => []])->toHtml())->toBe($script)
        ->and(Markup::island('PostCard', [], '')->toHtml())->toContain('data-veneer-props>{}</script>');
});

it('escapes the characters that can close the script tag, also in the json of scriptJson()', function () {
    expect(Markup::scriptJson(['a' => "</script><!--&\u{2028}\u{2029}"]))
        ->toBe('{"a":"\u003c/script\u003e\u003c!--\u0026\u2028\u2029"}');
});

it('takes the props of an island from an Arrayable object', function () {
    $props = new class implements Arrayable
    {
        public function toArray(): array
        {
            return ['post' => ['title' => 'Shown', 'presented' => true]];
        }
    };

    expect(Markup::island('PostCard', $props, '')->toHtml())
        ->toContain('data-veneer-props>{"post":{"title":"Shown","presented":true}}</script>');
});

it('refuses an island name that does not match the pattern', function (mixed $name) {
    expect(fn () => Markup::island($name, [], ''))
        ->toThrow(InvalidArgumentException::class, 'the name of an island must match /^[A-Za-z][A-Za-z0-9_.-]*$/');
})->with([
    'a space' => ['Post Card'],
    'empty' => [''],
    'a digit first' => ['1Card'],
    'a quote' => ['Card"'],
    'a tag' => ['<b>'],
    'a newline at the end' => ["PostCard\n"],
    'not ASCII' => ["Caf\u{e9}"],
    'not a string' => [42],
    'null' => [null],
]);

it('names the bad island name in the error', function () {
    expect(fn () => Markup::islandName('Post Card'))->toThrow(InvalidArgumentException::class, 'The name is "Post Card".');
});

it('accepts each island name that matches the pattern', function (string $name) {
    expect(Markup::islandName($name))->toBe($name);
})->with(['PostCard', 'a', 'x9.Y_z-w', 'Z-']);

it('refuses island props that are not a JSON object', function (mixed $props) {
    expect(fn () => Markup::island('PostCard', $props, ''))->toThrow(InvalidArgumentException::class, 'props');
})->with([
    'a list' => [[1, 2]],
    'a string' => ['post'],
    'a number' => [1],
    'null' => [null],
    'a collection of a list' => [collect([1, 2])],
]);
