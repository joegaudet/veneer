<?php

declare(strict_types=1);

namespace Veneer\Laravel;

use stdClass;

/**
 * The rendered page: the RenderResult of the render contract (packages/ssr/src/contract.ts).
 *
 * - status: the HTTP status of the page, for example 404 when no route of the app matches.
 * - head: the HTML for the <head>: the title and the meta tags.
 * - body: the HTML of the app, for the <body>.
 * - headers: the headers to add to the response. Each name is in lower case.
 * - state: the state for the browser, `{url, props}`, as the sidecar sent it. Each JSON object is
 *   a stdClass object, so Markup::stateScript() writes `{}` for an empty object again.
 */
final readonly class Result
{
    /**
     * @param  array<string, string>  $headers
     */
    public function __construct(
        public int $status,
        public string $head,
        public string $body,
        public array $headers,
        public stdClass $state,
    ) {}

    /**
     * Makes a Result from the decoded JSON of the sidecar (objects as stdClass).
     *
     * @throws Unavailable with the name of the first field that does not keep the contract
     */
    public static function fromJson(mixed $value): self
    {
        $invalid = fn (string $field) => new Unavailable("the sidecar sent a result that does not keep the contract: {$field}");
        if (! $value instanceof stdClass) {
            throw $invalid('result');
        }
        $status = $value->status ?? null;
        $head = $value->head ?? null;
        $body = $value->body ?? null;
        $headers = $value->headers ?? null;
        $state = $value->state ?? null;
        if (! is_int($status)) {
            throw $invalid('status');
        }
        if (! is_string($head)) {
            throw $invalid('head');
        }
        if (! is_string($body)) {
            throw $invalid('body');
        }
        if (! $headers instanceof stdClass || array_filter(get_object_vars($headers), fn ($header) => ! is_string($header)) !== []) {
            throw $invalid('headers');
        }
        if (! $state instanceof stdClass || ! is_string($state->url ?? null) || ! ($state->props ?? null) instanceof stdClass) {
            throw $invalid('state');
        }
        $names = [];
        foreach (get_object_vars($headers) as $name => $header) {
            $names[strtolower((string) $name)] = $header;
        }

        return new self($status, $head, $body, $names, $state);
    }

    /** True when the app redirected: a 3xx status with a location header. The renderer sends 302. */
    public function isRedirect(): bool
    {
        return $this->status >= 300 && $this->status < 400 && $this->location() !== null;
    }

    /** The location of a redirect, for example "/posts/2", or null. */
    public function location(): ?string
    {
        return $this->headers['location'] ?? null;
    }
}
