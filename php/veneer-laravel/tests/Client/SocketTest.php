<?php

declare(strict_types=1);

// The client with real sockets on 127.0.0.1, with no Http::fake: a refused connection, a
// sidecar that does not answer in time, and the proxy of the environment.

use Veneer\Laravel\Client;
use Veneer\Laravel\Unavailable;

/** A port with no server: a connection to it is refused. */
function closedPort(): int
{
    $server = stream_socket_server('tcp://127.0.0.1:0');
    $port = (int) substr(strrchr(stream_socket_get_name($server, false), ':'), 1);
    fclose($server);

    return $port;
}

/**
 * A server that never answers: the system accepts each connection, and nobody reads it.
 *
 * @return array{0: resource, 1: string} the server and its URL
 */
function silentServer(): array
{
    $server = stream_socket_server('tcp://127.0.0.1:0');

    return [$server, 'http://'.stream_socket_get_name($server, false)];
}

it('raises unavailable with the URL when the connection is refused', function (string $call) {
    $url = 'http://127.0.0.1:'.closedPort();
    $client = new Client($url, 0.5);

    expect(fn () => $call === 'render' ? $client->render('/') : $client->island('PostCard'))
        ->toThrow(Unavailable::class, "the sidecar at {$url} is not available");
})->with(['render', 'island']);

it('is not healthy when the connection is refused', function () {
    expect((new Client('http://127.0.0.1:'.closedPort(), 0.5))->healthy())->toBeFalse();
});

it('raises unavailable when the sidecar does not answer in time', function (string $call) {
    [$server, $url] = silentServer();
    $client = new Client($url, 0.2);

    $started = microtime(true);
    expect(fn () => $call === 'render' ? $client->render('/') : $client->island('PostCard'))
        ->toThrow(Unavailable::class, 'timed out');
    expect(microtime(true) - $started)->toBeLessThan(1.5);
    fclose($server);
})->with(['render', 'island']);

it('does not use the proxy of the environment', function (string $call) {
    [$proxy, $proxyUrl] = silentServer();
    $restore = [setEnv('http_proxy', $proxyUrl), setEnv('HTTP_PROXY', $proxyUrl)];
    $client = new Client('http://veneer-sidecar.invalid:4300', 0.5);

    try {
        expect(fn () => $call === 'render' ? $client->render('/') : $client->island('PostCard'))->toThrow(Unavailable::class);
    } finally {
        array_map(fn (Closure $restore) => $restore(), $restore);
    }
    // No connection came to the proxy.
    expect(@stream_socket_accept($proxy, 0.1))->toBeFalse();
    fclose($proxy);
})->with(['render', 'island']);
