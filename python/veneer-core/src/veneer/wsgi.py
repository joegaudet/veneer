"""Veneer for a plain WSGI app (PEP 3333), with no framework.

```python
import veneer
import veneer.wsgi

config = veneer.Config(assets={"scripts": ["/assets/app.js"]})


def app(environ, start_response):
    post = load_post(environ)
    return veneer.wsgi.render(environ, start_response, {"post": post}, config=config)
```
"""

from __future__ import annotations

import http
import logging
from collections.abc import Callable, Mapping
from typing import Any
from urllib.parse import quote

from .config import Config, forwarded_headers
from .pages import is_path, render_island, render_page, response_headers

#: The logger of the fallback warnings.
logger = logging.getLogger("veneer")

#: The characters that stay as they are in the path of the URL, as in `escape_uri_path()` of
#: Django: the "reserved" and "unreserved" characters of RFC 3986, with no ";", "=" and "?".
PATH_SAFE = "/:@&+$,-_.!~*'()"
#: The characters that stay as they are in the query, as in `iri_to_uri()` of Django. "%" stays,
#: so an escape in the query stays.
QUERY_SAFE = "/#%[]=:;$&()+,!?*@'~"

Environ = Mapping[str, Any]
StartResponse = Callable[..., Any]


def request_url(environ: Environ) -> str:
    """The path and the query of the request, escaped: `SCRIPT_NAME`, `PATH_INFO` and
    `QUERY_STRING`. It is the same URL as `request.get_full_path()` of Django.
    """
    # PEP 3333: the path is the bytes of the request, decoded as latin-1.
    raw = (environ.get("SCRIPT_NAME", "") + environ.get("PATH_INFO", "")).encode("latin-1")
    url = quote(raw, safe=PATH_SAFE)
    query = environ.get("QUERY_STRING", "")
    if query:
        url += "?" + quote(query.encode("latin-1"), safe=QUERY_SAFE)
    return url


def request_headers(environ: Environ) -> dict[str, str]:
    """The headers of the request, with names in lower case: `HTTP_ACCEPT_LANGUAGE` is
    `accept-language`. `CONTENT_TYPE` and `CONTENT_LENGTH` are there too.
    """
    headers = {}
    for key, value in environ.items():
        if key.startswith("HTTP_"):
            headers[key[5:].replace("_", "-").lower()] = value
        elif key in ("CONTENT_TYPE", "CONTENT_LENGTH") and value:
            headers[key.replace("_", "-").lower()] = value
    return headers


def status_line(status: int) -> str:
    """The status line of WSGI, for example `404 Not Found`."""
    try:
        phrase = http.HTTPStatus(status).phrase
    except ValueError:
        phrase = "Unknown"
    return f"{status} {phrase}"


def render(
    environ: Environ,
    start_response: StartResponse,
    props: Mapping[str, Any] | None = None,
    *,
    status: int | None = None,
    config: Config | None = None,
) -> list[bytes]:
    """Renders the page of the request with the Ember app, through the render sidecar. Calls
    `start_response` and returns the body, as a WSGI app does.

    - `props` is a mapping: the data of the page. The props are public in the page source.
    - `status` replaces the status of the sidecar, for example 404.
    - `config` is a `veneer.Config`. The default is `Config()`.

    The response is the HTML document of `veneer.document()` with the options of the config
    (`assets`, `lang`, `root_id`), and the headers of the render result. A redirect of the app
    gives a 302 answer with the location. A request URL that is not a path on this site, such as
    `//host/x`, gives 404. When the sidecar is not available and `config.fallback` is true, the
    page has no server HTML: the app renders in the browser from the props. A warning goes to
    the logger `veneer`.

    Raises `RenderError` when the sidecar refuses the request, `Unavailable` when the sidecar is
    not available and the fallback is off, and `UnsafeRedirect` for a redirect that is not a
    path.
    """
    config = config or Config()
    url = request_url(environ)
    if not is_path(url):
        start_response(status_line(404), [("content-type", "text/plain; charset=utf-8")])
        return [b"Not Found"]
    page = render_page(
        config.client(),
        url,
        props,
        headers=forwarded_headers(request_headers(environ), config.forward_headers),
        fallback=config.fallback,
        logger=logger,
    )
    headers = list(response_headers(page).items())
    if page.location is not None:
        redirect = [("location", page.location), ("content-type", "text/html; charset=utf-8")]
        start_response(status_line(302), [*redirect, ("content-length", "0"), *headers])
        return [b""]
    html = config.document(page).encode("utf-8")
    start_response(
        status_line(page.status if status is None else status),
        [
            ("content-type", "text/html; charset=utf-8"),
            ("content-length", str(len(html))),
            *headers,
        ],
    )
    return [html]


def island(
    environ: Environ,
    name: str,
    props: Mapping[str, Any] | None = None,
    *,
    config: Config | None = None,
) -> str:
    """Renders one island with the sidecar, and returns its markup (a str of HTML).

    The sidecar gets the forwarded headers of the request. When the sidecar is not available and
    `config.fallback` is true, the markup has an empty body and a warning goes to the logger
    `veneer`. See `veneer.render_island()` for the errors.
    """
    config = config or Config()
    return render_island(
        config.client(),
        name,
        props,
        headers=forwarded_headers(request_headers(environ), config.forward_headers),
        fallback=config.fallback,
        logger=logger,
    )
