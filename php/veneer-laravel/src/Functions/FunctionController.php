<?php

declare(strict_types=1);

namespace Veneer\Laravel\Functions;

use Illuminate\Contracts\Config\Repository;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Throwable;
use Veneer\Laravel\Json;
use Veneer\Laravel\Veneer;

/**
 * The endpoint POST {prefix}/{name} of the server functions. It is in the "web" group, so the
 * CSRF check of Laravel (the X-CSRF-Token header) comes first. VeneerServiceProvider gives a
 * failed CSRF check the 403 answer of the contract. Then, in the order of the contract: the
 * Origin (403), a declared name (404), the content type (415), the size (413), the body (400),
 * the schema (422) and the run (500, or 200).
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
        if ($type !== 'application/json') {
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
        $args = Schema::parseBody($text);
        if ($args === null) {
            return self::refuse(400, 'invalid');
        }
        [$checked, $fields] = Schema::checkArgs($function->args, $args);
        if ($fields !== null) {
            return self::answer(422, ['ok' => false, 'error' => ['kind' => 'invalid', 'fields' => $fields]]);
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
