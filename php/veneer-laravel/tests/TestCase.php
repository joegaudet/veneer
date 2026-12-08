<?php

declare(strict_types=1);

namespace Veneer\Laravel\Tests;

use Orchestra\Testbench\TestCase as Base;
use Veneer\Laravel\VeneerServiceProvider;
use Workbench\App\WorkbenchServiceProvider;

/**
 * Each test runs the workbench app (workbench/app): the routes and the views of the tests. The
 * sidecar URL is SIDECAR. The Http::fake tests fake this host. No test sends a request to it.
 */
abstract class TestCase extends Base
{
    public const SIDECAR = 'http://sidecar.test:4300';

    protected function getPackageProviders($app): array
    {
        return [VeneerServiceProvider::class, WorkbenchServiceProvider::class];
    }

    protected function defineEnvironment($app): void
    {
        $app['config']->set('veneer.sidecar_url', self::SIDECAR);
        $app['config']->set('veneer.timeout', 0.5);
        // The session cookie of the "web" group needs a key.
        $app['config']->set('app.key', 'base64:'.base64_encode(str_repeat('k', 32)));
        $app['config']->set('veneer.functions.routes', __DIR__.'/../workbench/routes/veneer.php');
    }
}
