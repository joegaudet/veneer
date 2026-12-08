<?php

declare(strict_types=1);

namespace Veneer\Laravel;

use Illuminate\Contracts\Debug\ExceptionHandler;
use Illuminate\Cookie\Middleware\EncryptCookies;
use Illuminate\Http\Request;
use Illuminate\Routing\ResponseFactory;
use Illuminate\Session\TokenMismatchException;
use Illuminate\Support\Facades\Blade;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\ServiceProvider;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Veneer\Laravel\Functions\Form;
use Veneer\Laravel\Functions\FunctionController;
use Veneer\Laravel\Functions\FunctionsCommand;

/**
 * Loads Veneer into a Laravel app: the config "veneer", the view "veneer::page", the service
 * Veneer, the response macro veneer(), the Blade directive @veneerIsland, the endpoint of the
 * server functions and the command veneer:functions. Laravel finds this provider in
 * "extra.laravel" of composer.json.
 */
final class VeneerServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->mergeConfigFrom(__DIR__.'/../config/veneer.php', 'veneer');
        $this->app->singleton(Veneer::class);
    }

    public function boot(): void
    {
        $this->loadViewsFrom(__DIR__.'/../resources/views', 'veneer');
        $this->publishes([__DIR__.'/../config/veneer.php' => $this->app->configPath('veneer.php')], 'veneer-config');
        $this->publishes([__DIR__.'/../resources/views' => $this->app->resourcePath('views/vendor/veneer')], 'veneer-views');

        // @veneerIsland('PostCard', ['post' => $post]) writes Veneer::island('PostCard', [...]).
        // https://laravel.com/docs/12.x/blade#extending-blade
        Blade::directive('veneerIsland', fn (string $expression) => '<?php echo \\'.Facades\Veneer::class."::island({$expression}); ?>");

        // return response()->veneer(['post' => $post]) in a controller: Veneer::render() with the
        // current request. https://laravel.com/docs/12.x/responses#response-macros
        $app = $this->app;
        ResponseFactory::macro('veneer', fn (mixed $props = [], ?int $status = null, ?string $view = null, array $data = []) => $app->make(Veneer::class)->render($app->make(Request::class), $props, $status, $view, $data));

        // The form cookie (veneer-form, or __Host-veneer-form on HTTPS) keeps the contract bytes (base64url JSON), so EncryptCookies of
        // the "web" group must not encrypt it. It holds only the error and the texts of a form.
        // https://laravel.com/docs/12.x/responses#cookies-and-encryption
        EncryptCookies::except([Form::COOKIE, Form::SECURE_COOKIE]);

        $this->bootFunctions();
    }

    /**
     * POST {prefix}/{name} in the "web" group, so the CSRF check of Laravel applies. A prefix of
     * null adds no route. https://laravel.com/docs/12.x/packages#routes
     */
    private function bootFunctions(): void
    {
        if ($this->app->runningInConsole()) {
            $this->commands([FunctionsCommand::class]);
        }
        // A bad JS manifest stops the app when it boots, not at the first call.
        // https://laravel.com/docs/12.x/lifecycle
        if ($this->app['config']->get('veneer.functions.js_manifest') !== null) {
            $this->app->booted(fn () => $this->app->make(Veneer::class)->functions());
        }
        $prefix = $this->app['config']->get('veneer.functions.prefix');
        if ($prefix === null) {
            return;
        }
        if (! $this->app->routesAreCached()) {
            Route::middleware('web')->post(trim((string) $prefix, '/').'/{name}', FunctionController::class)->name('veneer.function');
        }

        // A failed CSRF check gets the 403 answer of the contract, not the 419 page of Laravel.
        // Handler::render() makes the TokenMismatchException an HttpException (419) before it
        // calls the callbacks. https://laravel.com/docs/12.x/errors#rendering-exceptions
        $this->callAfterResolving(ExceptionHandler::class, function (ExceptionHandler $handler) {
            if (method_exists($handler, 'renderable')) {
                $handler->renderable(function (HttpException $error, Request $request) {
                    return $error->getPrevious() instanceof TokenMismatchException && $request->routeIs('veneer.function')
                        ? FunctionController::refuse(403, 'forbidden')
                        : null;
                });
            }
        });
    }
}
