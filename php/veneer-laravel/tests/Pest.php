<?php

declare(strict_types=1);

use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Promise\Create;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Veneer\Laravel\Tests\TestCase;

uses(TestCase::class)->in(__DIR__);

/** The cases of a fixture file in tests/Fixtures, as the positional arguments of a test. */
function fixtureCases(string $file, array $fields): array
{
    $cases = require __DIR__."/Fixtures/{$file}.php";

    return array_map(fn (array $case) => array_map(fn (string $field) => $case[$field], $fields), $cases);
}

/** Fakes the answers of the sidecar: path => answer. */
function sidecar(array $answers): void
{
    Http::preventStrayRequests();
    Http::fake(array_combine(
        array_map(fn (string $path) => TestCase::SIDECAR.$path, array_keys($answers)),
        array_values($answers),
    ));
}

/** A failed connection, as Guzzle gives it for a refused connection or a timeout. */
function failedConnection(string $message = 'cURL error 7: Failed to connect to sidecar.test port 4300'): Closure
{
    return fn (Request $request) => Create::rejectionFor(new ConnectException($message, $request->toPsrRequest()));
}

/** The last request that the fake sidecar got. */
function lastRequest(): Request
{
    return Http::recorded()->last()[0];
}

/**
 * The cases of a shared fixture file of @veneer-ts/ssr (packages/ssr/tests/fixtures). Each JSON
 * object is a stdClass object, so `{}` stays an object. VENEER_ROOT sets the root of the monorepo.
 */
function sharedFixture(string $file): array|stdClass
{
    $root = getenv('VENEER_ROOT') ?: dirname(__DIR__, 3);

    return json_decode(file_get_contents("{$root}/packages/ssr/tests/fixtures/{$file}"), false, 512, JSON_THROW_ON_ERROR);
}

/** The shared cases of pageHtml() (page-html.json), as the arguments page, options and html. */
function sharedPageCases(): array
{
    $cases = sharedFixture('page-html.json');

    return array_combine(array_column($cases, 'name'), array_map(fn (object $case) => [$case->page, $case->options, $case->html], $cases));
}

/** The shared cases of islandMarkup() (island-markup.json), as the arguments name, props, body and markup. */
function sharedIslandCases(): array
{
    $cases = [];
    foreach (sharedFixture('island-markup.json') as $index => $case) {
        $cases["{$index}: {$case->name}"] = [$case->name, $case->props, $case->body, $case->markup];
    }

    return $cases;
}

/** Sets an environment variable for the process and gives back a function that restores it. */
function setEnv(string $name, string $value): Closure
{
    $saved = getenv($name);
    putenv("{$name}={$value}");

    return fn () => putenv($saved === false ? $name : "{$name}={$saved}");
}
