"""Veneer for a plain ASGI app, with no framework. It uses the async client: install
`veneer-core[async]` (httpx).

```python
import veneer
import veneer.asgi

config = veneer.Config(assets={"scripts": ["/assets/app.js"]})


async def app(scope, receive, send):
    post = await load_post(scope)
    await veneer.asgi.render(scope, send, {"post": post}, config=config)
```
"""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable, Mapping
from typing import Any
from urllib.parse import quote

from .config import Config, forwarded_headers
from .pages import is_path, render_island_async, render_page_async, response_headers
from .wsgi import PATH_SAFE, QUERY_SAFE

#: The logger of the fallback warnings.
logger = logging.getLogger("veneer")

Scope = Mapping[str, Any]
Send = Callable[[dict[str, Any]], Awaitable[None]]


def request_url(scope: Scope) -> str:
    """The path and the query of the request, escaped. It is the URL of `request.url` of
    Starlette, with no scheme and no host: `scope["path"]` and `scope["query_string"]`.
    """
    url = quote(scope["path"].encode("utf-8"), safe=PATH_SAFE)
    query = scope.get("query_string", b"")
    if query:
        url += "?" + quote(query, safe=QUERY_SAFE)
    return url


def request_headers(scope: Scope) -> dict[str, str]:
    """The headers of the request, with names in lower case. For a name that the request has
    more than one time, the first value, as `request.headers` of Starlette gives.
    """
    headers: dict[str, str] = {}
    for name, value in scope.get("headers", []):
        headers.setdefault(name.decode("latin-1").lower(), value.decode("latin-1"))
    return headers


async def _send(send: Send, status: int, headers: list[tuple[str, str]], body: bytes) -> None:
    await send(
        {
            "type": "http.response.start",
            "status": status,
            "headers": [
                (name.encode("latin-1"), value.encode("latin-1")) for name, value in headers
            ],
        }
    )
    await send({"type": "http.response.body", "body": body})


async def render(
    scope: Scope,
    send: Send,
    props: Mapping[str, Any] | None = None,
    *,
    status: int | None = None,
    config: Config | None = None,
) -> None:
    """Renders the page of the request with the Ember app, through the render sidecar, and
    sends the response. It is the ASGI form of `veneer.wsgi.render()`, with the same arguments,
    the same answers and the same errors.
    """
    config = config or Config()
    url = request_url(scope)
    if not is_path(url):
        await _send(send, 404, [("content-type", "text/plain; charset=utf-8")], b"Not Found")
        return
    page = await render_page_async(
        config.async_client(),
        url,
        props,
        headers=forwarded_headers(request_headers(scope), config.forward_headers),
        fallback=config.fallback,
        logger=logger,
    )
    headers = list(response_headers(page).items())
    if page.location is not None:
        redirect = [("location", page.location), ("content-type", "text/html; charset=utf-8")]
        await _send(send, 302, [*redirect, ("content-length", "0"), *headers], b"")
        return
    html = config.document(page).encode("utf-8")
    content = [("content-type", "text/html; charset=utf-8"), ("content-length", str(len(html)))]
    await _send(send, page.status if status is None else status, content + headers, html)


async def island(
    scope: Scope,
    name: str,
    props: Mapping[str, Any] | None = None,
    *,
    config: Config | None = None,
) -> str:
    """Renders one island with the sidecar, and returns its markup. It is the ASGI form of
    `veneer.wsgi.island()`.
    """
    config = config or Config()
    return await render_island_async(
        config.async_client(),
        name,
        props,
        headers=forwarded_headers(request_headers(scope), config.forward_headers),
        fallback=config.fallback,
        logger=logger,
    )
