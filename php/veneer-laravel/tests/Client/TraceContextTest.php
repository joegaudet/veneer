<?php

declare(strict_types=1);

// The client sends the trace context of the host to the sidecar. The shared cases of
// @veneer-ts/ssr (packages/ssr/tests/fixtures/trace-context.json) are the reference: each host
// adapter sends the same headers.

use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use OpenTelemetry\API\Globals;
use OpenTelemetry\API\Instrumentation\Configurator;
use OpenTelemetry\API\Trace\Propagation\TraceContextPropagator;
use OpenTelemetry\API\Trace\Span;
use OpenTelemetry\API\Trace\SpanContext;
use OpenTelemetry\API\Trace\TraceFlags;
use OpenTelemetry\API\Trace\TraceState;
use OpenTelemetry\Context\Propagation\TextMapPropagatorInterface;
use Veneer\Laravel\Client;
use Veneer\Laravel\Tests\TestCase;
use Veneer\Laravel\TraceContext;

const TRACE_TOKEN = 'a-token-of-the-sidecar-0123456789abcdef';

/** Sets the propagator of OpenTelemetry, as an SDK does. The API alone has one that does nothing. */
function propagator(TextMapPropagatorInterface $propagator): void
{
    Globals::reset();
    Globals::registerInitializer(fn (Configurator $configurator) => $configurator->withPropagator($propagator));
}

/** Runs $run with the span of the case as the active span. */
function withSpan(?stdClass $span, Closure $run): void
{
    if ($span === null) {
        $run();

        return;
    }
    $flags = $span->sampled ? TraceFlags::SAMPLED : TraceFlags::DEFAULT;
    $state = $span->tracestate === '' ? null : new TraceState($span->tracestate);
    $scope = Span::wrap(SpanContext::create($span->traceId, $span->spanId, $flags, $state))->activate();
    try {
        $run();
    } finally {
        $scope->detach();
    }
}

/** The trace headers of a request that the fake sidecar got. */
function sentTraceHeaders(Request $request): array
{
    $headers = [];
    foreach (TraceContext::HEADERS as $name) {
        if ($request->hasHeader($name)) {
            $headers[$name] = $request->header($name)[0];
        }
    }

    return $headers;
}

function traceCases(): array
{
    $cases = sharedFixture('trace-context.json');

    return array_combine(array_column($cases, 'name'), array_map(fn (object $case) => [$case->span, (array) $case->headers], $cases));
}

beforeEach(function () {
    $this->client = new Client(TestCase::SIDECAR, 0.5, TRACE_TOKEN);
    sidecar([
        '/render' => Http::response(['status' => 200, 'head' => '', 'body' => '', 'headers' => (object) [], 'state' => ['url' => '/a', 'props' => (object) []]]),
        '/island' => Http::response(['status' => 200, 'html' => '<p></p>']),
        '/function' => Http::response(['ok' => true, 'value' => null, 'refresh' => false]),
        '/health' => Http::response('ok'),
    ]);
    propagator(TraceContextPropagator::getInstance());
});

afterEach(fn () => Globals::reset());

it('has the shared cases', function () {
    expect(count(traceCases()))->toBeGreaterThanOrEqual(4);
});

it('sends the trace headers with a render, an island and a function call', function (?stdClass $span, array $headers) {
    withSpan($span, function () {
        $this->client->render('/a');
        $this->client->island('Card');
        $this->client->callFunction('a', new stdClass, []);
    });

    $requests = Http::recorded()->map(fn (array $pair) => $pair[0]);
    expect($requests->map(fn (Request $request) => $request->url())->all())->toBe([
        TestCase::SIDECAR.'/render', TestCase::SIDECAR.'/island', TestCase::SIDECAR.'/function',
    ]);
    foreach ($requests as $request) {
        expect(sentTraceHeaders($request))->toBe($headers)
            ->and($request->header('Authorization'))->toBe(['Bearer '.TRACE_TOKEN])
            ->and($request->header('Content-Type'))->toBe(['application/json']);
    }
})->with(traceCases());

it('sends no trace header with the default propagator of the API', function () {
    Globals::reset();

    withSpan(traceCases()['a sampled span'][0], fn () => $this->client->render('/a'));

    expect(sentTraceHeaders(lastRequest()))->toBe([]);
});

it('sends no trace header with the health check', function () {
    withSpan(traceCases()['a sampled span'][0], fn () => $this->client->healthy());

    expect(sentTraceHeaders(lastRequest()))->toBe([]);
});

it('sends only the trace headers of the propagator', function () {
    propagator(new class implements TextMapPropagatorInterface
    {
        public function fields(): array
        {
            return [];
        }

        public function inject(mixed &$carrier, $setter = null, $context = null): void
        {
            $carrier['traceparent'] = '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01';
            $carrier['authorization'] = 'Bearer other';
            $carrier['baggage'] = 'a=b';
        }

        public function extract($carrier, $getter = null, $context = null): \OpenTelemetry\Context\ContextInterface
        {
            return \OpenTelemetry\Context\Context::getCurrent();
        }
    });

    $this->client->render('/a');

    $request = lastRequest();
    expect($request->header('traceparent'))->toBe(['00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01'])
        ->and($request->header('Authorization'))->toBe(['Bearer '.TRACE_TOKEN])
        ->and($request->hasHeader('baggage'))->toBeFalse();
});
