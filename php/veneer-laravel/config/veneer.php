<?php

declare(strict_types=1);

// The config of Veneer. Publish it with:
//
//     php artisan vendor:publish --tag=veneer-config

return [
    // The URL of the render sidecar. Use a private address only: the sidecar trusts the host.
    // The default is the env var VENEER_URL, or http://127.0.0.1:4300.
    'sidecar_url' => env('VENEER_URL') ?: 'http://127.0.0.1:4300',

    // The token of the sidecar: the same value as VENEER_SIDECAR_TOKEN or --token-file of
    // veneer-sidecar. Each request to the sidecar then has the header "Authorization: Bearer
    // TOKEN". The default is the env var VENEER_TOKEN. With null, the requests have no token.
    'token' => env('VENEER_TOKEN') ?: null,

    // The time limit, in seconds, to connect to the sidecar, and for all of one request.
    'timeout' => 2,

    // The request headers that go to the sidecar. The Ember app can read only these headers.
    // The names go in lower case. Do not add "cookie" or "authorization": load the data in
    // Laravel and send it as props.
    'forward_headers' => ['accept-language'],

    // When the sidecar is not available, send the page for the browser only: an empty body and
    // the state script with the props. The Ember app then renders the page in the browser. When
    // false, Veneer::render() and the islands throw Veneer\Laravel\Unavailable.
    'fallback' => true,

    // The view of the page. "veneer::page" is the view of the package. It writes the same bytes
    // as pageHtml() of @veneer-ts/ssr, with the options below.
    'view' => 'veneer::page',

    // The tags of the Ember app in the page of "veneer::page" (the options of pageHtml() of
    // @veneer-ts/ssr):
    // - styles: the URLs of the style sheets: <link rel="stylesheet" href="URL">.
    // - scripts: the URLs of the module scripts: <script type="module" src="URL"></script>.
    // - head: more HTML for the end of the <head>, as it is.
    // - body: more HTML for the end of the <body>, after the state script, as it is.
    // For Vite, publish the views (php artisan vendor:publish --tag=veneer-views) and write
    // @vite(...) in the <head> of resources/views/vendor/veneer/page.blade.php.
    'assets' => [
        'styles' => [],
        'scripts' => [],
        'head' => '',
        'body' => '',
    ],

    // The lang attribute of <html>, for example "en". With null, <html> has no lang.
    'lang' => null,

    // The id of a <div> around the HTML of the app. With null, the HTML of the app goes directly
    // in <body>: the root element of the Ember app is then <body>, as in the layout of the Rails
    // gem. The Django template uses "veneer-root".
    'root_id' => null,

    // The server functions. VeneerServiceProvider adds POST /{prefix}/{name} in the "web"
    // middleware group, so the CSRF check of Laravel applies: the client sends the token of the
    // state script in the X-CSRF-Token header.
    // - routes: the file that declares the functions with Veneer::function(). Veneer loads it
    //   when it exists.
    // - prefix: the path prefix of the endpoint. With null, Veneer adds no route.
    // - allowed_origins: the origins, other than the site, that can call the functions, for
    //   example ['https://blog.example']. A call with no Origin header is permitted.
    // - js_manifest: the JS manifest of the functions that the render sidecar runs (veneer
    //   manifest <module> --runtime js --out FILE), for example base_path('js-functions.json').
    //   Veneer checks a call of a "js" function as a call of a PHP function, then sends it to the
    //   sidecar (POST /function). With null, there are no "js" functions.
    // - timeout: the time limit, in seconds, of one call of a "js" function in the sidecar. It is
    //   not "timeout" above. The default is the time limit of the sidecar (10 s) and a margin.
    'functions' => [
        'routes' => base_path('routes/veneer.php'),
        'prefix' => '_veneer/fn',
        'allowed_origins' => [],
        'js_manifest' => null,
        'timeout' => 12,
    ],
];
