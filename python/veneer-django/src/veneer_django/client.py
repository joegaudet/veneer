"""The client of the render sidecar of `@veneer-ts/ssr`, with the settings of Django.

`render()` posts a render request as JSON to `POST /render` and returns the render result.
`island()` posts an island request to `POST /island` and returns the markup of the island.
`healthy()` calls `GET /health`. The URL, the token and the timeout come from the setting
`VENEER`.

Each function uses the sync client of the core package (`veneer.Client`), with
`DjangoJSONEncoder`. The errors and the result are the classes of the core package.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from django.core.serializers.json import DjangoJSONEncoder
from veneer import Client, RenderError, Result, Unavailable, VeneerError

from .conf import veneer_settings

__all__ = [
    "RenderError",
    "Result",
    "Unavailable",
    "VeneerError",
    "from_settings",
    "healthy",
    "island",
    "render",
]


def from_settings() -> Client:
    """The client of the sidecar of the setting `VENEER`: its `SIDECAR_URL`, its `TOKEN` and its
    `TIMEOUT`. The client encodes the props with `DjangoJSONEncoder`, so dates, decimals and
    UUIDs become strings.
    """
    config = veneer_settings()
    return Client(
        config["SIDECAR_URL"],
        timeout=config["TIMEOUT"],
        encoder=DjangoJSONEncoder,
        token=config["TOKEN"],
    )


def render(
    url: str,
    headers: Mapping[str, str] | None = None,
    props: Mapping[str, Any] | None = None,
) -> Result:
    """Renders the page at `url` (a path and a query) with the sidecar.

    `headers` are the request headers that the app can read. `props` is the data for the page.
    `DjangoJSONEncoder` encodes the props, so dates, decimals and UUIDs become strings.

    Raises `Unavailable` when the sidecar cannot render now, and `RenderError` when the sidecar
    refuses the request.
    """
    return from_settings().render(url, headers, props)


def island(
    name: str,
    props: Mapping[str, Any] | None = None,
    headers: Mapping[str, str] | None = None,
) -> str:
    """Renders one island with the sidecar: one Ember component of the islands of the sidecar
    module (`renderIsland`). Returns the markup of the island (`island_markup()` with the HTML
    of the component).

    `name` is the name of the island, for example `"PostCard"`. `props` is a mapping: the args
    of the component. `DjangoJSONEncoder` encodes it. `headers` are the request headers that the
    app can read.

    Raises `ValueError` for a bad name and `TypeError` for props that are not a mapping, before
    it sends a request. Raises `RenderError` when the sidecar refuses the request (4xx), for
    example 404 for an unknown island, and `Unavailable` when the sidecar cannot render now.
    """
    return from_settings().island(name, props, headers)


def healthy() -> bool:
    """True when the sidecar answers `GET /health` with 200. This function does not raise."""
    return from_settings().healthy()
