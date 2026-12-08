<?php

declare(strict_types=1);

namespace Veneer\Laravel;

use Closure;
use Illuminate\Contracts\Config\Repository;
use Illuminate\Contracts\Container\Container;
use Illuminate\Contracts\Routing\ResponseFactory;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Routing\Redirector;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\HtmlString;
use InvalidArgumentException;
use stdClass;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Symfony\Component\HttpFoundation\Cookie;
use Veneer\Laravel\Functions\Form;
use Veneer\Laravel\Functions\Manifest;
use Veneer\Laravel\Functions\Names;
use Veneer\Laravel\Functions\Rules;
use Veneer\Laravel\Functions\Schema;
use Veneer\Laravel\Functions\ServerFunction;

/**
 * The service of Veneer: the page render, the islands, the server functions and the client of
 * the sidecar.
 * The facade Veneer\Laravel\Facades\Veneer, the response macro veneer() and the Blade
 * directive @veneerIsland use it.
 */
final class Veneer
{
    /** The media type of the props-only answer: PROPS_MEDIA_TYPE of @veneer-ts/ssr. */
    public const PROPS_MEDIA_TYPE = 'application/vnd.veneer.props+json';

    /** The CSRF field of Laravel: ValidateCsrfToken reads it. A server form writes it as a hidden field. */
    public const CSRF_FIELD = '_token';

    /** @var array<string, ServerFunction>|null the server functions by their names in kebab case; null before the routes file loads */
    private ?array $functions = null;

    /** True when the function that runs now called refresh(). */
    private bool $refresh = false;

    /** fn (Request $request): mixed, the context of a call of a "js" function; null gives {} */
    private ?Closure $context = null;

    public function __construct(private readonly Container $container, private readonly Repository $config) {}

    /**
     * Declares a server function. The client calls POST {prefix}/{name in kebab case}.
     *
     * - name: the name in snake case, for example "create_comment".
     * - args: the Laravel rules of the args (see Rules::schema()), for example
     *   ['post_id' => 'required|integer|min:1']. They make the JSON Schema of the manifest. The
     *   schema check of Veneer checks each call before the function runs, not the validator.
     * - run: fn (Request $request, array $args): mixed. The args have the keys in snake case.
     *   The value goes through the result schema of returns(): a key that it does not declare
     *   is not sent.
     *
     * @throws InvalidArgumentException for a bad name, a name two times, or a rule that cannot convert
     */
    public function function(string $name, array $args, Closure $run): ServerFunction
    {
        $functions = $this->functions();
        $wire = Names::snakeToKebab($name);
        if (isset($functions[$wire])) {
            throw new InvalidArgumentException("the server function {$name} has a declaration two times");
        }
        try {
            $schema = Rules::schema($args);
        } catch (InvalidArgumentException $error) {
            throw new InvalidArgumentException("the args of the server function {$name}: {$error->getMessage()}", 0, $error);
        }

        return $this->functions[$wire] = new ServerFunction($wire, $schema, $run);
    }

    /**
     * Sets the context of each call of a "js" function: fn (Request $request): mixed. The render
     * sidecar gives it to the function. It must give a JSON object (see Json::object()), for
     * example ['user' => $request->user()?->only('id', 'name')]. With no callback, the context
     * is {}. The context goes to the sidecar only: send only data that the function needs.
     */
    public function functionContext(Closure $context): void
    {
        $this->context = $context;
    }

    /**
     * The context of a call of a "js" function for the request.
     *
     * @throws InvalidArgumentException when the callback gives a value that is not a JSON object
     */
    public function contextFor(Request $request): array|stdClass
    {
        return Json::object($this->context === null ? [] : ($this->context)($request), 'the context of a JS server function');
    }

    /** In a server function: the client gets the props of the page again after the call. */
    public function refresh(): void
    {
        $this->refresh = true;
    }

    /**
     * The server functions, by their names in kebab case. The first call loads the file of the
     * config "veneer.functions.routes", when it exists, then the "js" functions of the JS manifest
     * of the config "veneer.functions.js_manifest", when it is set.
     *
     * @return array<string, ServerFunction>
     *
     * @throws InvalidArgumentException for a bad JS manifest, or a name in the JS manifest and in the host
     */
    public function functions(): array
    {
        if ($this->functions === null) {
            $this->functions = [];
            $path = $this->config->get('veneer.functions.routes');
            if (is_string($path) && $path !== '' && is_file($path)) {
                // require, not require_once: a new app (each test) loads the file again.
                (static function (string $path): void {
                    require $path;
                })($path);
            }
            $manifest = $this->config->get('veneer.functions.js_manifest');
            if (is_string($manifest) && $manifest !== '') {
                foreach (Manifest::readJs($manifest) as $function) {
                    if (isset($this->functions[$function->name])) {
                        throw new InvalidArgumentException("the server function {$function->name} is in the JS manifest {$manifest} and in the host");
                    }
                    $this->functions[$function->name] = $function;
                }
            }
        }

        return $this->functions;
    }

    /** The server function with this name in kebab case, or null. */
    public function declared(string $name): ?ServerFunction
    {
        return $this->functions()[$name] ?? null;
    }

    /**
     * Runs a server function with the checked args. $refresh is true when it called refresh().
     */
    public function run(ServerFunction $function, Request $request, array $args, ?bool &$refresh = null): mixed
    {
        $this->refresh = false;
        try {
            return ($function->run)($request, $args);
        } finally {
            $refresh = $this->refresh;
            $this->refresh = false;
        }
    }

    /** The bytes of the manifest of the declared functions: manifestJson() of @veneer-ts/ssr. */
    public function manifestJson(): string
    {
        return Schema::manifestJson(array_values($this->functions()));
    }

    /**
     * Renders the page of the Ember app for the request, through the render sidecar.
     *
     * - props: the data of the page, a JSON object (see Json::object()): an array with string
     *   keys, a model, a resource or a presenter. The props are in the page source: send only
     *   data that the user may see.
     * - status: the HTTP status of the response. Without it, the status of the sidecar applies,
     *   for example 404 when no route of the app matches.
     * - view: the view of the page. The default is the config "veneer.view".
     * - data: more data for the view. The view also gets $veneerHead, $veneerBody and
     *   $veneerState (HtmlString), and the options of the document: $veneerAssets, $veneerLang
     *   and $veneerRootId (see pageHtml()). These names replace the same names in data.
     *
     * The sidecar gets the path and the query of the request, the request headers of the config
     * "veneer.forward_headers" and the props, the CSRF field and token when the request has a
     * session, and the form state of the form cookie of the scheme (Form::readCookie()). The page and the
     * props-only answer put them in the state, and delete the cookie. When the app redirects, the response is a
     * redirect to the same path. When the sidecar is not available and the config
     * "veneer.fallback" is true, the page has an empty body and the state script, and a warning
     * goes to the log: the Ember app renders the page in the browser.
     *
     * When the Accept header asks for the props (see wantsProps()), the sidecar gets no request:
     * the response is the state of the page as JSON (the text of the state script), with the
     * status (default 200), "Cache-Control: no-store" and "Vary: Accept". The page also has
     * "Vary: Accept".
     *
     * @throws InvalidArgumentException when the props are not a JSON object, before a request
     * @throws NotFoundHttpException when the URL of the request is not a path on this site
     * @throws RenderError when the sidecar refuses the request (4xx)
     * @throws Unavailable when the sidecar is not available and the fallback is off
     * @throws UnsafeRedirect when the app redirects to a location that is not a path on this site
     */
    public function render(Request $request, mixed $props = [], ?int $status = null, ?string $view = null, array $data = []): Response|RedirectResponse
    {
        $props = Json::object($props, 'the props of a page');
        $url = $request->getRequestUri();
        if (! self::isPath($url)) {
            throw new NotFoundHttpException('the URL is not a path on this site');
        }
        $view ??= (string) $this->config->get('veneer.view');
        // The client of the server functions sends the token in the X-CSRF-Token header, and a
        // server form in the field CSRF_FIELD.
        $csrf = $request->hasSession() ? $request->session()->token() : null;
        // The raw Cookie header: the first cookie of the scheme, as the contract reads it.
        $form = Form::readCookie($request->headers->get('Cookie'), $request->isSecure());
        $state = self::state((object) ['url' => $url, 'props' => $props], $csrf, $form);
        if (self::wantsProps($request->headers->get('Accept'))) {
            return self::shown($request, new Response(Markup::scriptJson($state), $status ?? 200, [
                'Content-Type' => 'application/json',
                'Cache-Control' => 'no-store',
                'Vary' => 'Accept',
            ]));
        }

        try {
            $result = $this->client()->render($url, $this->forwardedHeaders($request), $props, $csrf === null ? null : ['field' => self::CSRF_FIELD, 'token' => $csrf], $form);
        } catch (Unavailable $error) {
            if (! $this->config->get('veneer.fallback')) {
                throw $error;
            }
            Log::warning("veneer: the sidecar is not available ({$error->getMessage()}). The page renders in the browser only.");

            return self::shown($request, $this->page($view, $data, '', '', $state, $status ?? 200)->setVary('Accept', false));
        }

        if ($result->isRedirect()) {
            $location = (string) $result->location();
            if (! self::isPath($location)) {
                throw new UnsafeRedirect('the sidecar sent a redirect to a location that is not a path on this site: '.json_encode($location, JSON_UNESCAPED_SLASHES));
            }
            $response = $this->container->make(Redirector::class)->to($location, $result->status);
        } else {
            $response = self::shown($request, $this->page($view, $data, $result->head, $result->body, self::state($result->state, $csrf, $form), $status ?? $result->status));
        }
        foreach ($result->headers as $name => $value) {
            if ($name !== 'location') {
                $response->headers->set($name, $value);
            }
        }
        if (! $result->isRedirect()) {
            // A cache must not give the props-only answer for the page, or the reverse.
            $response->setVary('Accept', false);
        }

        return $response;
    }

    /**
     * The markup of one island: the server HTML of an Ember component and its props. The Ember
     * app boots the island in the browser with bootIslands() of @veneer-ts/ember.
     *
     * - name: the name of the island in the sidecar module, for example "PostCard". It must match
     *   Markup::ISLAND_NAME.
     * - props: the args of the component, a JSON object (see Json::object()). The props are in
     *   the page source: send only data that the user may see.
     * - request: the request of the forwarded headers. The default is the current request.
     *
     * When the sidecar is not available and the config "veneer.fallback" is true, the markup has
     * an empty body and a warning goes to the log: the island renders in the browser only.
     *
     * @throws InvalidArgumentException for a bad name or props that are not a JSON object, before a request
     * @throws RenderError when the sidecar refuses the request (4xx), for example for an unknown island
     * @throws Unavailable when the sidecar is not available and the fallback is off
     */
    public function island(mixed $name, mixed $props = [], ?Request $request = null): HtmlString
    {
        $name = Markup::islandName($name);
        $props = Json::object($props, 'the props of an island');
        $request ??= $this->container->bound('request') ? $this->container->make('request') : null;

        try {
            return new HtmlString($this->client()->island($name, $props, $this->forwardedHeaders($request)));
        } catch (Unavailable $error) {
            if (! $this->config->get('veneer.fallback')) {
                throw $error;
            }
            Log::warning("veneer: the sidecar is not available ({$error->getMessage()}). The island {$name} renders in the browser only.");

            return Markup::island($name, $props, '');
        }
    }

    /**
     * A client of the sidecar for the calls of "js" functions: the URL and the token of the
     * config, with the time limit "veneer.functions.timeout", not the render timeout.
     */
    public function functionClient(): Client
    {
        $token = $this->config->get('veneer.token');

        return new Client((string) $this->config->get('veneer.sidecar_url'), (float) $this->config->get('veneer.functions.timeout', 12), $token === null ? null : (string) $token);
    }

    /** A client of the sidecar with the URL, the timeout and the token of the config. */
    public function client(): Client
    {
        $token = $this->config->get('veneer.token');

        return new Client((string) $this->config->get('veneer.sidecar_url'), (float) $this->config->get('veneer.timeout'), $token === null ? null : (string) $token);
    }

    /**
     * The request headers that go to the sidecar: the headers of the config
     * "veneer.forward_headers" that the request has, with names in lower case.
     *
     * @return array<string, string>
     */
    public function forwardedHeaders(?Request $request): array
    {
        $headers = [];
        foreach ((array) $this->config->get('veneer.forward_headers', []) as $name) {
            $name = strtolower((string) $name);
            $value = $request?->headers->get($name);
            if ($value !== null) {
                $headers[$name] = $value;
            }
        }

        return $headers;
    }

    /**
     * True for a path on this site: it starts with one "/", and it has no space, no control
     * character and no backslash. A browser reads "//host" and "/\host" as a URL of a different
     * host. It is isPath() of packages/ssr/src/parse.ts, with the backslash of the Django package.
     */
    public static function isPath(string $url): bool
    {
        return str_starts_with($url, '/')
            && ! str_starts_with($url, '//')
            && preg_match('/[\s\p{Z}\p{Cc}\\\\]/u', $url) === 0;
    }

    /**
     * The full HTML document of a page with the options of the config ("veneer.assets",
     * "veneer.lang" and "veneer.root_id"): Markup::pageHtml(). The view "veneer::page" writes
     * the same bytes. For other options, call Markup::pageHtml().
     *
     * @throws InvalidArgumentException when the page or the assets do not have the right form
     */
    public function pageHtml(array|object $page): string
    {
        return Markup::pageHtml($page, $this->assets(), $this->lang(), $this->rootId());
    }

    /**
     * The page for the browser only, with the options of the config: Markup::fallbackPageHtml().
     *
     * @throws InvalidArgumentException when the state or the assets do not have the right form
     */
    public function fallbackPageHtml(array|object $state): string
    {
        return Markup::fallbackPageHtml($state, $this->assets(), $this->lang(), $this->rootId());
    }

    /**
     * True when an Accept header asks for the props-only answer: one of the types of the list,
     * without its parameters, is PROPS_MEDIA_TYPE, in any case. It is wantsProps() of
     * packages/ssr/src/state.ts.
     */
    public static function wantsProps(?string $accept): bool
    {
        foreach (explode(',', (string) $accept) as $type) {
            if (strtolower(trim(explode(';', $type)[0])) === self::PROPS_MEDIA_TYPE) {
                return true;
            }
        }

        return false;
    }

    /**
     * The state of the page, after props: the CSRF token of the session and the CSRF field when
     * there is a session, then the form state of the veneer-form cookie when there is one.
     */
    private static function state(stdClass $state, ?string $csrf, ?stdClass $form): stdClass
    {
        $state = clone $state;
        if ($csrf !== null) {
            $state->csrf = $csrf;
            $state->csrfField = self::CSRF_FIELD;
        }
        if ($form !== null) {
            $state->form = $form;
        }

        return $state;
    }

    /**
     * A page or a props-only answer shows the form state, so it deletes the form cookie of the
     * scheme of the request, also a cookie with a bad value.
     */
    private static function shown(Request $request, Response $response): Response
    {
        if (Form::hasCookie($request->headers->get('Cookie'), $request->isSecure())) {
            $response->headers->setCookie(Cookie::fromString(Form::deleteCookie($request->isSecure())));
        }

        return $response;
    }

    private function page(string $view, array $data, string $head, string $body, stdClass $state, int $status): Response
    {
        $variables = [
            'veneerHead' => new HtmlString($head),
            'veneerBody' => new HtmlString($body),
            'veneerState' => Markup::stateScript($state),
            'veneerAssets' => $this->assets(),
            'veneerLang' => $this->lang(),
            'veneerRootId' => $this->rootId(),
        ];

        return $this->container->make(ResponseFactory::class)->view($view, [...$data, ...$variables], $status);
    }

    /**
     * The assets of the config "veneer.assets", with each key.
     *
     * @return array{styles: list<string>, scripts: list<string>, head: string, body: string}
     */
    private function assets(): array
    {
        return Markup::assets((array) $this->config->get('veneer.assets', []));
    }

    private function lang(): ?string
    {
        $lang = $this->config->get('veneer.lang');

        return $lang === null ? null : (string) $lang;
    }

    private function rootId(): ?string
    {
        $rootId = $this->config->get('veneer.root_id');

        return $rootId === null ? null : (string) $rootId;
    }
}
