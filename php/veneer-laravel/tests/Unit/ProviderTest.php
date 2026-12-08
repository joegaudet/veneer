<?php

declare(strict_types=1);

// The service provider: the config and its defaults, the files to publish, auto-discovery, the
// facade, the Blade directive and the response macro.

use Illuminate\Routing\ResponseFactory;
use Illuminate\Support\Facades\Blade;
use Illuminate\Support\ServiceProvider;
use Veneer\Laravel\Facades\Veneer as VeneerFacade;
use Veneer\Laravel\Veneer;
use Veneer\Laravel\VeneerServiceProvider;

/** The config file of the package, read again with the environment of now. */
function packageConfig(): array
{
    return require __DIR__.'/../../config/veneer.php';
}

it('has the defaults of the Rails gem and the Django package', function () {
    $restore = setEnv('VENEER_URL', '');
    $restoreToken = setEnv('VENEER_TOKEN', '');
    try {
        expect(packageConfig())->toBe([
            'sidecar_url' => 'http://127.0.0.1:4300',
            'token' => null,
            'timeout' => 2,
            'forward_headers' => ['accept-language'],
            'fallback' => true,
            'view' => 'veneer::page',
            'assets' => ['styles' => [], 'scripts' => [], 'head' => '', 'body' => ''],
            'lang' => null,
            'root_id' => null,
            'functions' => ['routes' => base_path('routes/veneer.php'), 'prefix' => '_veneer/fn', 'allowed_origins' => [], 'js_manifest' => null, 'timeout' => 12],
        ]);
    } finally {
        $restore();
        $restoreToken();
    }
});

it('takes the token from the env var VENEER_TOKEN', function () {
    $restore = setEnv('VENEER_TOKEN', 'env-token-0123456789abcdef0123456789');
    try {
        expect(packageConfig()['token'])->toBe('env-token-0123456789abcdef0123456789');
    } finally {
        $restore();
    }
});

it('takes the sidecar URL from the env var VENEER_URL', function () {
    $restore = setEnv('VENEER_URL', 'http://10.0.0.5:4300');
    try {
        expect(packageConfig()['sidecar_url'])->toBe('http://10.0.0.5:4300');
    } finally {
        $restore();
    }
});

it('merges the config of the package into the config of the app', function () {
    expect(config('veneer.view'))->toBe('veneer::page')
        ->and(config('veneer.forward_headers'))->toBe(['accept-language'])
        ->and(config('veneer.sidecar_url'))->toBe('http://sidecar.test:4300');
});

it('publishes the config and the views', function () {
    expect(ServiceProvider::pathsToPublish(VeneerServiceProvider::class, 'veneer-config'))
        ->toBe([realpath(__DIR__.'/../../src').'/../config/veneer.php' => config_path('veneer.php')])
        ->and(ServiceProvider::pathsToPublish(VeneerServiceProvider::class, 'veneer-views'))
        ->toBe([realpath(__DIR__.'/../../src').'/../resources/views' => resource_path('views/vendor/veneer')]);
});

it('is found by the package discovery of Laravel', function () {
    $composer = json_decode(file_get_contents(__DIR__.'/../../composer.json'), true);

    expect($composer['extra']['laravel'])->toBe([
        'providers' => [VeneerServiceProvider::class],
        'aliases' => ['Veneer' => VeneerFacade::class],
    ]);
});

it('has one service, and the facade gives it', function () {
    expect(app(Veneer::class))->toBe(app(Veneer::class))
        ->and(VeneerFacade::getFacadeRoot())->toBe(app(Veneer::class));
});

it('has the Blade directive @veneerIsland and the response macro veneer()', function () {
    expect(Blade::getCustomDirectives())->toHaveKey('veneerIsland')
        ->and(Blade::compileString("@veneerIsland('PostCard', ['n' => 1])"))
        ->toBe("<?php echo \\Veneer\\Laravel\\Facades\\Veneer::island('PostCard', ['n' => 1]); ?>")
        ->and(ResponseFactory::hasMacro('veneer'))->toBeTrue();
});
