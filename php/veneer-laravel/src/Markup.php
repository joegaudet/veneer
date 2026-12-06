<?php

declare(strict_types=1);

namespace Veneer\Laravel;

use Illuminate\Support\HtmlString;
use InvalidArgumentException;
use JsonException;
use stdClass;

/**
 * The state script, the markup of an island and the HTML document of a page. Each one has the
 * same bytes as the function of the package @veneer-ts/ssr in Node: stateScript()
 * (packages/ssr/src/state.ts), islandMarkup() (packages/ssr/src/island.ts), and pageHtml() and
 * fallbackPageHtml() (packages/ssr/src/page.ts). The Rails gem and the Django package write the
 * same bytes.
 */
final class Markup
{
    /**
     * The id of the state script. The `veneer` service of @veneer-ts/ember reads the tag with
     * this id. It is STATE_ID of @veneer-ts/ssr.
     */
    public const STATE_ID = 'veneer-state';

    /**
     * The pattern of an island name. The name goes into an attribute with no escape, so each
     * other name is an error. It is ISLAND_NAME of @veneer-ts/ssr (\z: no newline at the end).
     */
    public const ISLAND_NAME = '/\A[A-Za-z][A-Za-z0-9_.-]*\z/';

    /**
     * The escapes of scriptJson() in @veneer-ts/ssr. A string with "</script>" or "<!--" then
     * cannot close the tag. Lower case hex, as in JavaScript: the JSON_HEX_* flags of
     * json_encode() write "\u003C".
     */
    private const UNSAFE = [
        '<' => '\u003c',
        '>' => '\u003e',
        '&' => '\u0026',
        "\u{2028}" => '\u2028',
        "\u{2029}" => '\u2029',
    ];

    /**
     * The JSON of a value for a `<script type="application/json">` tag: Json::stringify() with
     * `<`, `>`, `&`, U+2028 and U+2029 escaped. The state script and the props of an island use it.
     *
     * @throws JsonException for a value that is not JSON
     */
    public static function scriptJson(mixed $value): string
    {
        return strtr(Json::stringify($value), self::UNSAFE);
    }

    /**
     * The state as a `<script type="application/json" id="veneer-state">` tag for the page.
     *
     * The state is `['url' => '/posts/1', 'props' => [...]]`, or the state of a Result. Empty
     * props (`[]`) are the empty object `{}`.
     *
     * @throws InvalidArgumentException when the state or its props are not a JSON object
     * @throws JsonException for a value that is not JSON
     */
    public static function stateScript(array|object $state): HtmlString
    {
        $state = Json::object($state, 'the state');
        if (is_array($state) && array_key_exists('props', $state)) {
            $state['props'] = Json::object($state['props'], 'the props of the state');
        } elseif ($state instanceof stdClass && property_exists($state, 'props')) {
            $state->props = Json::object($state->props, 'the props of the state');
        }

        return new HtmlString('<script type="application/json" id="'.self::STATE_ID.'">'.self::scriptJson($state).'</script>');
    }

    /**
     * The markup of an island, on one line:
     *
     *     <div data-veneer-island="NAME"><script type="application/json" data-veneer-props>PROPS</script><div data-veneer-root>BODY</div></div>
     *
     * - name: the name of the island, for example "PostCard". It must match ISLAND_NAME.
     * - props: a JSON object (see Json::object()), with the escapes of scriptJson().
     * - body: the HTML of the component from the sidecar, or "" in the fallback. The markup has
     *   it as it is.
     *
     * @throws InvalidArgumentException for a bad name, or props that are not a JSON object
     * @throws JsonException for a value that is not JSON
     */
    public static function island(mixed $name, mixed $props, string $body): HtmlString
    {
        $name = self::islandName($name);
        $props = Json::object($props, 'the props of an island');

        return new HtmlString(
            '<div data-veneer-island="'.$name.'">'
            .'<script type="application/json" data-veneer-props>'.self::scriptJson($props).'</script>'
            .'<div data-veneer-root>'.$body.'</div></div>'
        );
    }

    /**
     * The full HTML document of a page. It has the same bytes as pageHtml() of @veneer-ts/ssr
     * (packages/ssr/src/page.ts) for the same input, and the shape of the layout of veneer-rails:
     *
     *     <!DOCTYPE html>
     *     <html lang="LANG">
     *       <head>
     *         <meta charset="utf-8">
     *         <meta name="viewport" content="width=device-width, initial-scale=1">
     *         HEAD
     *         <link rel="stylesheet" href="STYLE">
     *         <script type="module" src="SCRIPT"></script>
     *         ASSETS HEAD
     *       </head>
     *       <body><div id="ROOT_ID">BODY</div>STATE SCRIPT ASSETS BODY</body>
     *     </html>
     *
     * - page: a Result, or an array or object with head, body and state. HEAD and BODY are the
     *   HTML of the sidecar, as it is. The state script is stateScript(state).
     * - assets: the tags of the app: styles (URLs), scripts (URLs of module scripts), head (HTML
     *   for the end of the <head>) and body (HTML after the state script). Each key is optional.
     * - lang: the lang attribute of <html>. With null, <html> has no lang.
     * - rootId: the id of a <div> around BODY. With null, BODY goes directly in <body>: the root
     *   element of the app is then <body>, as in the layout of veneer-rails.
     *
     * An empty part has no line. The body is on one line. The attributes escape &, ", < and >
     * (and not "'", as htmlspecialchars() does). The document ends with a newline.
     *
     * @param  array{styles?: list<string>, scripts?: list<string>, head?: string, body?: string}  $assets
     *
     * @throws InvalidArgumentException when the page or the assets do not have the right form
     */
    public static function pageHtml(array|object $page, array $assets = [], ?string $lang = null, ?string $rootId = null): string
    {
        $page = (array) $page;
        if (! is_string($page['head'] ?? null) || ! is_string($page['body'] ?? null) || ! array_key_exists('state', $page)) {
            throw new InvalidArgumentException('the page must have a head (string), a body (string) and a state, as a Result has');
        }
        $assets = self::assets($assets);
        $head = array_filter([
            $page['head'],
            ...array_map(fn (string $url) => '<link rel="stylesheet" href="'.self::attribute($url).'">', $assets['styles']),
            ...array_map(fn (string $url) => '<script type="module" src="'.self::attribute($url).'"></script>', $assets['scripts']),
            $assets['head'],
        ], fn (string $part) => $part !== '');
        $body = $rootId === null ? $page['body'] : '<div id="'.self::attribute($rootId).'">'.$page['body'].'</div>';

        return implode("\n", [
            '<!DOCTYPE html>',
            $lang === null ? '<html>' : '<html lang="'.self::attribute($lang).'">',
            '  <head>',
            '    <meta charset="utf-8">',
            '    <meta name="viewport" content="width=device-width, initial-scale=1">',
            ...array_map(fn (string $part) => "    {$part}", $head),
            '  </head>',
            '  <body>'.$body.self::stateScript($page['state'])->toHtml().$assets['body'].'</body>',
            '</html>',
            '',
        ]);
    }

    /**
     * The page for the browser only: the document of pageHtml() with no head HTML, an empty body
     * and the state script with the props. It has the same bytes as fallbackPageHtml() of the
     * package @veneer-ts/ssr. The options are the options of pageHtml().
     *
     * @param  array{styles?: list<string>, scripts?: list<string>, head?: string, body?: string}  $assets
     */
    public static function fallbackPageHtml(array|object $state, array $assets = [], ?string $lang = null, ?string $rootId = null): string
    {
        return self::pageHtml(['head' => '', 'body' => '', 'state' => $state], $assets, $lang, $rootId);
    }

    /**
     * The assets of pageHtml() with each key: styles, scripts, head and body.
     *
     * @return array{styles: list<string>, scripts: list<string>, head: string, body: string}
     *
     * @throws InvalidArgumentException for an unknown key or a value of the wrong type
     */
    public static function assets(array $assets): array
    {
        $keys = ['styles', 'scripts', 'head', 'body'];
        $unknown = array_diff(array_keys($assets), $keys);
        if ($unknown !== []) {
            throw new InvalidArgumentException('the assets have no key "'.implode('", "', $unknown).'". The keys are '.implode(', ', $keys).'.');
        }
        $assets += ['styles' => [], 'scripts' => [], 'head' => '', 'body' => ''];
        foreach (['styles', 'scripts'] as $key) {
            $urls = $assets[$key];
            if (! is_array($urls) || ! array_is_list($urls) || array_filter($urls, fn ($url) => ! is_string($url)) !== []) {
                throw new InvalidArgumentException("assets.{$key} must be a list of strings, for example ['/build/app.js']");
            }
        }
        foreach (['head', 'body'] as $key) {
            if (! is_string($assets[$key])) {
                throw new InvalidArgumentException("assets.{$key} must be a string of HTML");
            }
        }

        return $assets;
    }

    /**
     * A value for a double-quoted attribute: it escapes &, ", < and >, as pageHtml() of the
     * package @veneer-ts/ssr does.
     */
    public static function attribute(string $value): string
    {
        return strtr($value, ['&' => '&amp;', '"' => '&quot;', '<' => '&lt;', '>' => '&gt;']);
    }

    /**
     * The name of an island.
     *
     * @throws InvalidArgumentException when the name is not a string that matches ISLAND_NAME
     */
    public static function islandName(mixed $name): string
    {
        if (is_string($name) && preg_match(self::ISLAND_NAME, $name) === 1) {
            return $name;
        }

        throw new InvalidArgumentException(
            'the name of an island must match /^[A-Za-z][A-Za-z0-9_.-]*$/, for example "PostCard". '
            .'The name is '.(is_string($name) ? json_encode($name, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE) : get_debug_type($name)).'.'
        );
    }
}
