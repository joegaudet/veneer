<?php

declare(strict_types=1);

namespace Veneer\Laravel\Facades;

use Illuminate\Support\Facades\Facade;

/**
 * @method static \Illuminate\Http\Response|\Illuminate\Http\RedirectResponse render(\Illuminate\Http\Request $request, mixed $props = [], ?int $status = null, ?string $view = null, array $data = [])
 * @method static \Illuminate\Support\HtmlString island(string $name, mixed $props = [], ?\Illuminate\Http\Request $request = null)
 * @method static \Veneer\Laravel\Client client()
 * @method static array<string, string> forwardedHeaders(?\Illuminate\Http\Request $request)
 * @method static string pageHtml(array|object $page)
 * @method static string fallbackPageHtml(array|object $state)
 * @method static \Veneer\Laravel\Functions\ServerFunction function(string $name, array $args, \Closure $run)
 * @method static void refresh()
 * @method static void functionContext(\Closure $context)
 * @method static \Veneer\Laravel\Client functionClient()
 * @method static array<string, \Veneer\Laravel\Functions\ServerFunction> functions()
 * @method static string manifestJson()
 *
 * @see \Veneer\Laravel\Veneer
 */
final class Veneer extends Facade
{
    protected static function getFacadeAccessor(): string
    {
        return \Veneer\Laravel\Veneer::class;
    }
}
