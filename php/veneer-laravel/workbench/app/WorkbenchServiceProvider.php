<?php

declare(strict_types=1);

namespace Workbench\App;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\View;
use Illuminate\Support\ServiceProvider;
use Veneer\Laravel\Facades\Veneer;

/** The app of the tests: its routes and its views (workbench/resources/views). Only the tests load it. */
final class WorkbenchServiceProvider extends ServiceProvider
{
    /** The props of a post. */
    public const POST = ['title' => 'From Laravel', 'tags' => ['a', 'b']];

    public function boot(): void
    {
        View::addLocation(__DIR__.'/../resources/views');

        Route::get('/posts/{id}', fn (Request $request) => Veneer::render($request, ['post' => self::POST]));
        Route::get('/presented', fn (Request $request) => Veneer::render($request, ['post' => new PostPresenter('Shown')]));
        Route::get('/invalid', fn (Request $request) => Veneer::render($request, [1, 2]));
        Route::get('/form', fn (Request $request) => Veneer::render($request, ['errors' => ['title is empty']], status: 422));
        Route::get('/custom', fn (Request $request) => Veneer::render($request, ['n' => 1], view: 'custom', data: [
            'userName' => 'Ana',
            ...($request->has('replace') ? ['veneerBody' => 'the data cannot replace this'] : []),
        ]));
        Route::get('/macro', fn () => response()->veneer(status: 201));
        // A page in the "web" group: it has a session, so the state script carries the CSRF token.
        Route::middleware('web')->get('/web/posts/{id}', fn (Request $request) => Veneer::render($request));

        Route::view('/islands/show', 'islands.show', ['post' => self::POST]);
        Route::view('/islands/presented', 'islands.presented');
        Route::view('/islands/unknown', 'islands.unknown');
        Route::view('/islands/bad-name', 'islands.bad-name');
        Route::view('/islands/bad-props', 'islands.bad-props');
        Route::get('/islands/facade', fn () => Veneer::island('PostCard', ['post' => self::POST]));
    }
}
