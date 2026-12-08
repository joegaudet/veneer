<?php

declare(strict_types=1);

namespace Veneer\Laravel\Functions;

use Illuminate\Contracts\Config\Repository;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Log;
use JsonException;
use stdClass;
use Symfony\Component\HttpFoundation\Cookie;
use Throwable;
use Veneer\Laravel\Json;
use Veneer\Laravel\Unavailable;
use Veneer\Laravel\Veneer;

/**
 * The endpoint POST {prefix}/{name} of the server functions. It is in the "web" group, so the
 * CSRF check of Laravel (the X-CSRF-Token header) comes first. VeneerServiceProvider gives a
 * failed CSRF check the 403 answer of the contract. Then, in the order of the contract: the
 * Origin (403), a declared name (404), the content type (415), the size (413), the body (400),
 * the schema (422) and the run (500, or 200). The render sidecar runs a "js" function: the
 * controller sends it the checked call (forward()).
 *
 * A server form posts application/x-www-form-urlencoded, with the CSRF token in the field
 * "_token" (ValidateCsrfToken reads it). Form::args() makes the args from the fields. With
 * Veneer-Function: 1 (the JavaScript path), the answer is the JSON of the contract; else it is a
 * 303 to the return path (back()).
 */
final class FunctionController
{
    public function __invoke(Request $request, Veneer $veneer, Repository $config, string $name): Response
    {
        if (! self::originAllowed($request, (array) $config->get('veneer.functions.allowed_origins', []))) {
            return self::refuse(403, 'forbidden');
        }
        $function = Names::isFunctionName($name) ? $veneer->declared($name) : null;
        if ($function === null) {
            return self::refuse(404, 'not-found');
        }
        $type = strtolower(trim(explode(';', (string) $request->headers->get('Content-Type', ''))[0]));
        $form = $type === Form::CONTENT_TYPE;
        if ($type !== 'application/json' && ! $form) {
            return self::refuse(415, 'invalid');
        }
        // Read one byte more than the limit, and do not trust Content-Length.
        // shortcut: the TrimStrings and CSRF middleware of Laravel already read the whole JSON body,
        // so this cap gives only the 413. Add a global middleware before TrimStrings if the limit
        // must also limit the memory.
        $text = (string) stream_get_contents($request->getContent(true), Schema::MAX_BODY_BYTES + 1);
        if (strlen($text) > Schema::MAX_BODY_BYTES) {
            return self::refuse(413, 'invalid');
        }
        // A form body: the raw body, not $request->input(). PHP and TrimStrings change the fields.
        $formFields = $form ? Form::parseBody($text) : null;
        $args = $form ? ($formFields === null ? null : Form::args($function->args, $formFields, Veneer::CSRF_FIELD)) : Schema::parseBody($text);
        if ($args === null) {
            return self::refuse(400, 'invalid');
        }
        [$checked, $fields] = Schema::checkArgs($function->args, $args);
        $invalid = $fields === null ? null : ['kind' => 'invalid', 'fields' => Form::unmasked($fields)];
        $answer = $invalid !== null
            ? self::answer(422, ['ok' => false, 'error' => $invalid])
            : self::call($veneer, $request, $function, $checked);
        // The JavaScript path of a server form sends Veneer-Function: 1 and gets the JSON answer.
        if (! $form || $request->headers->get('Veneer-Function') === '1') {
            return $answer;
        }

        return self::back($request, $function, $formFields, $answer, $invalid);
    }

    /** Runs the function with the checked args: the JSON answer 200, or 500. */
    private static function call(Veneer $veneer, Request $request, ServerFunction $function, stdClass $checked): Response
    {
        if ($function->runtime === 'js') {
            return self::forward($veneer, $request, $function->name, $checked);
        }

        try {
            $refresh = false;
            $value = $veneer->run($function, $request, Schema::toHost($function->args, $checked), $refresh);
            $body = Json::stringify(['ok' => true, 'value' => Schema::shapeResult($function->result, $value), 'refresh' => $refresh]);
        } catch (Throwable $error) {
            // The answer has no detail of the error: it can contain a secret.
            report($error);

            return self::refuse(500, 'failed');
        }

        return new Response($body, 200, self::HEADERS);
    }

    /**
     * The answer of a form post with no JavaScript: 303 to the return path. A 422 or a 500 also
     * sets the form cookie (Form::cookie()), so the next render shows the error and the values. A
     * 422 keeps its fields: $invalid, the error of the args check, else the error of a 422 of the
     * sidecar. Each other status is "failed".
     *
     * @param  list<array{0: string, 1: string}>  $fields
     */
    private static function back(Request $request, ServerFunction $function, array $fields, Response $answer, ?array $invalid): Response
    {
        $response = new Response('', 303, ['Location' => Form::returnPath(Form::last($fields, '_veneer_return')), 'Cache-Control' => 'no-store']);
        $status = $answer->getStatusCode();
        if ($status !== 200) {
            // The error of the args check, not its JSON again: json_decode() refuses a key that starts with a NUL byte.
            $error = $invalid ?? ($status === 422 ? (array) json_decode((string) $answer->getContent())->error : ['kind' => 'failed']);
            $values = Form::values($function->args, $fields, Veneer::CSRF_FIELD);
            // Symfony writes the cookie again in its own form; the name, the value and the attributes stay.
            $response->headers->setCookie(Cookie::fromString(Form::cookie($function->name, $error, $values, $request->isSecure())));
        }

        return $response;
    }

    /**
     * Sends the call of a "js" function to the render sidecar, and gives the client its answer
     * when the answer keeps the contract. Each other answer gives 500 failed and one log line.
     * The log line never has the token: the message of a ConnectionException has the URL, not
     * the headers.
     */
    private static function forward(Veneer $veneer, Request $request, string $name, stdClass $args): Response
    {
        try {
            $context = $veneer->contextFor($request);
        } catch (Throwable $error) {
            Log::error("veneer: no context for the JS function {$name}: {$error->getMessage()}");

            return self::refuse(500, 'failed');
        }
        try {
            [$status, $body] = $veneer->functionClient()->callFunction($name, $args, $context);
        } catch (Unavailable $error) {
            Log::error("veneer: the sidecar call of the JS function {$name} failed: {$error->getMessage()}");

            return self::refuse(500, 'failed');
        }
        if (! self::isContractAnswer($status, $body)) {
            Log::error("veneer: the sidecar answered {$status} for the JS function {$name}, not an answer of the contract");

            return self::refuse(500, 'failed');
        }

        return new Response($body, $status, self::HEADERS);
    }

    /**
     * True when $text is the body of the contract for $status (200, 404, 422 or 500):
     * isContractAnswer() of packages/ssr/tests/functions/forward-host.ts.
     */
    private static function isContractAnswer(int $status, string $text): bool
    {
        try {
            $body = json_decode($text, false, 512, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            return false;
        }
        if (! $body instanceof stdClass) {
            return false;
        }
        $keys = self::sortedKeys($body);
        if ($status === 200) {
            return $keys === ['ok', 'refresh', 'value'] && $body->ok === true && is_bool($body->refresh);
        }
        $error = $body->error ?? null;
        if ($keys !== ['error', 'ok'] || $body->ok !== false || ! $error instanceof stdClass) {
            return false;
        }
        $errorKeys = self::sortedKeys($error);

        return match ($status) {
            404 => $errorKeys === ['kind'] && $error->kind === 'not-found',
            500 => $errorKeys === ['kind'] && $error->kind === 'failed',
            422 => $errorKeys === ['fields', 'kind'] && $error->kind === 'invalid' && $error->fields instanceof stdClass
                && self::isFieldList($error->fields),
            default => false,
        };
    }

    /** True when each value is a list of strings. */
    private static function isFieldList(stdClass $fields): bool
    {
        foreach (get_object_vars($fields) as $list) {
            if (! is_array($list) || count(array_filter($list, 'is_string')) !== count($list)) {
                return false;
            }
        }

        return true;
    }

    /** @return list<string> */
    private static function sortedKeys(stdClass $object): array
    {
        $keys = array_map('strval', array_keys(get_object_vars($object)));
        sort($keys, SORT_STRING);

        return $keys;
    }

    private const HEADERS = ['Content-Type' => 'application/json', 'Cache-Control' => 'no-store'];

    /** An answer with no value: {"ok":false,"error":{"kind":KIND}}. */
    public static function refuse(int $status, string $kind): Response
    {
        return self::answer($status, ['ok' => false, 'error' => ['kind' => $kind]]);
    }

    private static function answer(int $status, array $result): Response
    {
        return new Response(Json::stringify($result), $status, self::HEADERS);
    }

    /**
     * A host with a CSRF token permits a call with no Origin. An Origin must be the site (the
     * scheme, the host and the port of the request) or one of the allowed origins.
     */
    private static function originAllowed(Request $request, array $allowed): bool
    {
        $origin = $request->headers->get('Origin');

        return $origin === null || $origin === $request->getSchemeAndHttpHost() || in_array($origin, $allowed, true);
    }
}
