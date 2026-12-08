<?php

declare(strict_types=1);

// Manifest::readJs(): the JS manifest that `veneer manifest <module> --runtime js` writes. The
// checks are a port of parseManifest() and readSchema() of packages/ssr/src/functions.ts, with
// the same messages.

use Veneer\Laravel\Functions\Manifest;

/** The JS manifest of function-forward.json in a temporary file, with a change. */
function jsManifestWith(Closure $change): string
{
    $manifest = sharedFixture('function-forward.json')->manifest;
    $change($manifest);
    $path = tempnam(sys_get_temp_dir(), 'veneer-js-manifest');
    file_put_contents($path, json_encode($manifest, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES));

    return $path;
}

it('reads the functions of the JS manifest of the fixture', function () {
    $functions = Manifest::readJs(jsManifestWith(fn () => null));

    expect(array_map(fn ($function) => $function->name, $functions))->toBe(['echo-js', 'fail-js', 'refresh-js', 'slow-js'])
        ->and($functions[0]->runtime)->toBe('js')
        ->and($functions[0]->args['required'])->toBe(['text'])
        ->and($functions[0]->result['properties']['user']['type'])->toBe(['string', 'null']);
});

it('refuses a JS manifest that is not correct, with the path of the file', function (Closure $change, string $message) {
    $path = jsManifestWith($change);

    expect(fn () => Manifest::readJs($path))->toThrow(InvalidArgumentException::class, "the JS manifest {$path}: {$message}");
})->with([
    'a version that is not 1' => [fn ($m) => $m->version = 2, 'version must be 1'],
    'an unknown key' => [fn ($m) => $m->extra = true, 'a manifest has no key "extra"'],
    'functions that are not a list' => [fn ($m) => $m->functions = new stdClass, 'functions must be a list'],
    'a name that is not kebab case' => [fn ($m) => $m->functions[0]->name = 'echo_js', 'functions.0: name must be in kebab case'],
    'a function with an unknown key' => [fn ($m) => $m->functions[0]->run = 1, 'echo-js: a function has no key "run"'],
    'a name two times' => [fn ($m) => $m->functions[1]->name = 'echo-js', 'two functions have the name echo-js'],
    'a host function' => [fn ($m) => $m->functions[0]->runtime = 'host', 'echo-js: runtime must be "js"'],
    'args that are not an object schema' => [fn ($m) => $m->functions[1]->args = (object) ['type' => 'string'], 'fail-js.args: args must be an object schema that cannot be null'],
    'a type that is not in the subset' => [fn ($m) => $m->functions[0]->args->properties->text->type = 'date', 'echo-js.args.properties.text: type must be one of string, integer, number, boolean, null, array, object, or [<type>, "null"]'],
    'a key of a different type' => [fn ($m) => $m->functions[0]->args->properties->text->minimum = 1, 'echo-js.args.properties.text: a schema of type string has no key "minimum"'],
    'a count that is not an integer' => [fn ($m) => $m->functions[0]->args->properties->text->minLength = -1, 'echo-js.args.properties.text: minLength must be an integer of 0 or more'],
    'a low limit over the high limit' => [fn ($m) => $m->functions[0]->args->properties->text->maxLength = 0, 'echo-js.args.properties.text: minLength must not be more than maxLength'],
    'additionalProperties that is not false' => [fn ($m) => $m->functions[0]->args->additionalProperties = true, 'echo-js.args: additionalProperties must be false'],
    'a property that is not kebab case' => [fn ($m) => $m->functions[0]->args->properties->post_id = (object) ['type' => 'integer'], 'echo-js.args: property "post_id" must be in kebab case'],
    'required with no property' => [fn ($m) => $m->functions[0]->args->required = ['nope'], 'echo-js.args: required has "nope", not a property'],
    'an array with no items' => [fn ($m) => $m->functions[1]->result = (object) ['type' => 'array'], 'fail-js.result: an array schema must have items'],
    'an empty enum' => [fn ($m) => $m->functions[1]->result = (object) ['enum' => []], 'fail-js.result: enum must be a list of values'],
    'an enum value two times' => [fn ($m) => $m->functions[1]->result = (object) ['enum' => ['a', 'a']], 'fail-js.result: enum has a value two times'],
    'a schema with no type' => [fn ($m) => $m->functions[1]->result = new stdClass, 'fail-js.result: a schema must have a type or an enum'],
]);

it('refuses a JS manifest file that is not there or is not JSON', function () {
    $missing = sys_get_temp_dir().'/veneer-no-such-manifest.json';
    $bad = tempnam(sys_get_temp_dir(), 'veneer-js-manifest');
    file_put_contents($bad, '{');

    expect(fn () => Manifest::readJs($missing))->toThrow(InvalidArgumentException::class, "the JS manifest {$missing}: cannot read the file")
        ->and(fn () => Manifest::readJs($bad))->toThrow(InvalidArgumentException::class, "the JS manifest {$bad}: the file is not JSON");
});
