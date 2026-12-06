<?php

declare(strict_types=1);

namespace Veneer\Laravel;

use Illuminate\Http\Request;
use Illuminate\Routing\ResponseFactory;
use Illuminate\Support\Facades\Blade;
use Illuminate\Support\ServiceProvider;

/**
 * Loads Veneer into a Laravel app: the config "veneer", the view "veneer::page", the service
 * Veneer, the response macro veneer() and the Blade directive @veneerIsland. Laravel finds this
 * provider in "extra.laravel" of composer.json.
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
    }
}
