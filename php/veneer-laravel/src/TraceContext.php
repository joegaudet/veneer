<?php

declare(strict_types=1);

namespace Veneer\Laravel;

use OpenTelemetry\API\Globals;

/**
 * The trace context of the request to the sidecar: the W3C headers "traceparent" and
 * "tracestate" (https://www.w3.org/TR/trace-context/) of the active OpenTelemetry context. The
 * span of the sidecar is then a child of the span of the host.
 *
 * The package has no dependency on OpenTelemetry. It uses the API package (open-telemetry/api)
 * only when the app has it: Globals::propagator()->inject(), as
 * https://opentelemetry.io/docs/languages/php/propagation/ tells. With no OpenTelemetry, or with
 * no SDK and no propagator, there is no header.
 */
final class TraceContext
{
    /** The headers of the W3C Trace Context. */
    public const HEADERS = ['traceparent', 'tracestate'];

    /**
     * The trace headers of the active context: [] or an array with "traceparent" and, when the
     * trace has a state, "tracestate". No other header of the propagator goes to the sidecar.
     *
     * @return array<string, string>
     */
    public static function headers(): array
    {
        if (! class_exists(Globals::class)) {
            return [];
        }
        $carrier = [];
        Globals::propagator()->inject($carrier);
        $headers = [];
        foreach (self::HEADERS as $name) {
            $value = $carrier[$name] ?? null;
            if (is_string($value) && $value !== '') {
                $headers[$name] = $value;
            }
        }

        return $headers;
    }
}
