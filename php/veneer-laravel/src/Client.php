<?php

declare(strict_types=1);

namespace Veneer\Laravel;

use GuzzleHttp\Exception\TransferException;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use InvalidArgumentException;
use JsonException;
use stdClass;

/**
 * Sends requests to the render sidecar (packages/ssr/src/sidecar.ts) with the HTTP client of
 * Laravel, so a test can fake the sidecar with Http::fake().
 *
 *     $client = new Client('http://127.0.0.1:4300', timeout: 2);
 *     $result = $client->render('/posts/1', ['accept-language' => 'en'], ['post' => ['title' => 'Hello']]);
 *     $result->body; // "<main>...</main>"
 *
 * The client does not use the HTTP proxy of the environment (http_proxy, HTTP_PROXY): the
 * sidecar is on a private address.
 *
 * When the app has the OpenTelemetry API, each POST has the headers "traceparent" and
 * "tracestate" of the active context (TraceContext).
 *
 * With a token, each request has the header "Authorization: Bearer TOKEN". No message of an
 * error and no log line has the token. A stack trace does not show it (#[\SensitiveParameter]),
 * and print_r() and var_dump() do not show it (__debugInfo()).
 */
final class Client
{
    /** The message of a 401 of the sidecar when the client has no token. */
    public const NO_TOKEN = 'the sidecar answered 401: the client has no token. Give the client the token of the sidecar.';

    /** The message of a 401 of the sidecar when the client has a token. */
    public const BAD_TOKEN = 'the sidecar answered 401: the token of the client is incorrect. Give the client the token of the sidecar.';

    /** The URL of the sidecar, with no "/" at the end. */
    public readonly string $sidecarUrl;

    /** The time limit in seconds to connect, and for all of the request. */
    public readonly float $timeout;

    /** The token of the sidecar, or null. */
    private readonly ?string $token;

    /**
     * - token: the token of the sidecar (VENEER_SIDECAR_TOKEN or --token-file of
     *   veneer-sidecar). null or "" gives no token.
     *
     * @throws InvalidArgumentException when the URL is not an http or https URL, or when the
     *                                  token has a character that is not visible ASCII
     */
    public function __construct(string $sidecarUrl, int|float $timeout = 2, #[\SensitiveParameter] ?string $token = null)
    {
        $url = rtrim($sidecarUrl, '/');
        $scheme = parse_url($url, PHP_URL_SCHEME);
        if (! in_array($scheme, ['http', 'https'], true) || ! is_string(parse_url($url, PHP_URL_HOST))) {
            throw new InvalidArgumentException('the sidecar URL must be an http or https URL, for example http://127.0.0.1:4300. The URL is "'.$sidecarUrl.'".');
        }
        // A token with a character that is not visible ASCII cannot go in a header as it is.
        if ($token !== null && $token !== '' && preg_match('/\A[\x21-\x7e]+\z/', $token) !== 1) {
            throw new InvalidArgumentException('the token must be a string of visible ASCII characters, with no space');
        }
        $this->sidecarUrl = $url;
        $this->timeout = (float) $timeout;
        $this->token = $token === '' ? null : $token;
    }

    /**
     * The properties for print_r() and var_dump(), with no token.
     *
     * @return array{sidecarUrl: string, timeout: float, token: string|null}
     */
    public function __debugInfo(): array
    {
        return ['sidecarUrl' => $this->sidecarUrl, 'timeout' => $this->timeout, 'token' => $this->token === null ? null : '[FILTERED]'];
    }

    /**
     * Renders one page: `POST /render`.
     *
     * - url: the path and the query of the page, for example "/posts/1?tab=comments".
     * - headers: the request headers for the app, with names in lower case.
     * - props: the data of the page, a JSON object (see Json::object()).
     * - csrf: the CSRF field of the host and the token of the session, ['field' => ..., 'token' => ...].
     * - form: the state of the last form post that failed (Form::readCookie()).
     *
     * @param  array<string, string>  $headers
     * @param  array{field: string, token: string}|null  $csrf
     *
     * @throws RenderError when the sidecar refuses the request (4xx)
     * @throws Unavailable when the sidecar cannot render the page
     * @throws InvalidArgumentException when the props are not a JSON object
     */
    public function render(string $url, array $headers = [], mixed $props = [], ?array $csrf = null, ?stdClass $form = null): Result
    {
        $payload = ['url' => $url, 'headers' => (object) $headers, 'props' => Json::object($props, 'the props of a page')];
        if ($csrf !== null) {
            $payload['csrf'] = $csrf;
        }
        if ($form !== null) {
            $payload['form'] = $form;
        }

        return Result::fromJson($this->post('/render', $payload));
    }

    /**
     * Renders one island: one Ember component of the islands of the sidecar (`renderIsland`),
     * with `POST /island`. Returns the markup of the island (Markup::island() with the HTML of
     * the component).
     *
     * @param  array<string, string>  $headers
     *
     * @throws InvalidArgumentException for a bad name or props that are not a JSON object, before a request
     * @throws RenderError when the sidecar refuses the request (4xx), for example 404 for an unknown island
     * @throws Unavailable when the sidecar cannot render the island
     */
    public function island(mixed $name, mixed $props = [], array $headers = []): string
    {
        $payload = [
            'name' => Markup::islandName($name),
            'props' => Json::object($props, 'the props of an island'),
            'headers' => (object) $headers,
        ];
        $value = $this->post('/island', $payload);
        $invalid = fn (string $field) => new Unavailable("the sidecar sent an island that does not keep the contract: {$field}");
        if (! $value instanceof stdClass) {
            throw $invalid('result');
        }
        if (($value->status ?? null) !== 200) {
            throw $invalid('status');
        }
        if (! is_string($value->html ?? null)) {
            throw $invalid('html');
        }

        return $value->html;
    }

    /**
     * Calls a "js" server function in the sidecar: `POST /function` with the name, the checked
     * args (keys in kebab case) and the context. Returns the status and the body bytes as they
     * are: the caller checks them against the contract.
     *
     * @return array{0: int, 1: string}
     *
     * @throws Unavailable when there is no answer, for example a refused connection or the time limit
     */
    public function callFunction(string $name, stdClass $args, array|stdClass $context): array
    {
        $body = Json::stringify(['name' => $name, 'args' => $args, 'context' => $context]);
        $response = $this->send(fn (PendingRequest $request) => $request->withHeaders(TraceContext::headers())->withBody($body, 'application/json')->post($this->sidecarUrl.'/function'));

        return [$response->status(), $response->body()];
    }

    /** True when `GET /health` of the sidecar answers 200. It does not throw. */
    public function healthy(): bool
    {
        try {
            return $this->send(fn (PendingRequest $request) => $request->get($this->sidecarUrl.'/health'))->status() === 200;
        } catch (Unavailable) {
            return false;
        }
    }

    /**
     * Posts the payload as JSON. Returns the decoded JSON of a 200 answer, with each object as a
     * stdClass object.
     *
     * @throws RenderError for a 4xx status
     * @throws Unavailable for each other failure
     */
    private function post(string $path, array $payload): mixed
    {
        $body = Json::stringify($payload);
        $response = $this->send(fn (PendingRequest $request) => $request->withHeaders(TraceContext::headers())->withBody($body, 'application/json')->post($this->sidecarUrl.$path));
        $status = $response->status();
        if ($status === 200) {
            try {
                return json_decode($response->body(), false, 512, JSON_THROW_ON_ERROR);
            } catch (JsonException) {
                throw new Unavailable('the sidecar sent a body that is not JSON', $status);
            }
        }
        // The answer of the sidecar to a missing or bad token has no detail: the client knows if
        // it sent a token.
        if ($status === 401) {
            throw new RenderError($this->token === null ? self::NO_TOKEN : self::BAD_TOKEN, $status);
        }
        $message = $this->errorMessage($response);
        if ($status >= 400 && $status < 500) {
            throw new RenderError($message ?? "the sidecar answered {$status}", $status);
        }

        throw new Unavailable("the sidecar answered {$status}".($message === null ? '' : ": {$message}"), $status);
    }

    /**
     * Sends one request.
     *
     * @param  callable(PendingRequest): Response  $send
     *
     * @throws Unavailable when there is no answer
     */
    private function send(callable $send): Response
    {
        // "proxy" => "" sets CURLOPT_PROXY to "": curl then uses no proxy, also not the proxy of
        // the environment (https://curl.se/libcurl/c/CURLOPT_PROXY.html). The request option of
        // Guzzle replaces the HTTP_PROXY default of its client (GuzzleHttp\Client::configureDefaults).
        $request = Http::withOptions(['proxy' => ''])
            ->connectTimeout($this->timeout)
            ->timeout($this->timeout)
            ->accept('application/json');
        if ($this->token !== null) {
            $request = $request->withToken($this->token);
        }
        try {
            return $send($request);
        } catch (ConnectionException|TransferException $error) {
            throw new Unavailable("the sidecar at {$this->sidecarUrl} is not available: {$error->getMessage()}", null, $error);
        }
    }

    /** The `error` of a JSON answer of the sidecar, or null. */
    private function errorMessage(Response $response): ?string
    {
        $value = json_decode($response->body(), false);

        return $value instanceof stdClass && is_string($value->error ?? null) ? $value->error : null;
    }
}
