"""The Python core of Veneer: the client of the render sidecar, the state script, the markup of
an island, the page document and the fallback. It has no framework. `veneer.wsgi` and
`veneer.asgi` use it for a plain WSGI or ASGI app; veneer-django and veneer-fastapi use it too.

The async client (`veneer.aio.AsyncClient`) and `veneer.asgi` need `veneer-core[async]` (httpx).
"""

from .client import DEFAULT_SIDECAR_URL, Client, Result
from .config import DEFAULT_FORWARD_HEADERS, Config, forwarded_headers
from .errors import RenderError, Unavailable, UnsafeRedirect, VeneerError
from .islands import ISLAND_NAME, island_markup
from .pages import (
    PROPS_MEDIA_TYPE,
    Assets,
    Page,
    PropsAnswer,
    document,
    is_path,
    page_state,
    props_answer,
    render_island,
    render_island_async,
    render_page,
    render_page_async,
    response_headers,
    vary_accept,
    wants_props,
)
from .state import STATE_ID, script_json, state_script

__all__ = [
    "Assets",
    "DEFAULT_FORWARD_HEADERS",
    "DEFAULT_SIDECAR_URL",
    "ISLAND_NAME",
    "PROPS_MEDIA_TYPE",
    "STATE_ID",
    "Client",
    "Config",
    "Page",
    "PropsAnswer",
    "RenderError",
    "Result",
    "Unavailable",
    "UnsafeRedirect",
    "VeneerError",
    "document",
    "forwarded_headers",
    "is_path",
    "island_markup",
    "page_state",
    "props_answer",
    "render_island",
    "render_island_async",
    "render_page",
    "render_page_async",
    "response_headers",
    "script_json",
    "state_script",
    "vary_accept",
    "wants_props",
]
