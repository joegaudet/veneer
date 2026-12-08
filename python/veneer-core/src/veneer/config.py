"""The settings of a host with no framework adapter (WSGI, ASGI), and the forwarded headers."""

from __future__ import annotations

import os
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from typing import TYPE_CHECKING

from .client import DEFAULT_SIDECAR_URL, Client
from .pages import Assets, Page, as_assets, document
from .state import Encoder

if TYPE_CHECKING:
    from .aio import AsyncClient

#: The request headers that go to the sidecar when the config does not say.
DEFAULT_FORWARD_HEADERS = ("accept-language",)


def _sidecar_url() -> str:
    return os.environ.get("VENEER_URL") or DEFAULT_SIDECAR_URL


def _token() -> str | None:
    return os.environ.get("VENEER_TOKEN") or None


@dataclass(frozen=True)
class Config:
    """The settings of Veneer. Each field is optional."""

    #: The URL of the render sidecar. The default is the env var `VENEER_URL`, or
    #: `http://127.0.0.1:4300`. Use a private address only: the sidecar trusts the host.
    sidecar_url: str = field(default_factory=_sidecar_url)
    #: The time, in seconds, to wait for the sidecar.
    timeout: float = 2
    #: The time, in seconds, to wait for the sidecar for a call of a JS server function. The
    #: sidecar stops a function after 10 s (`--function-timeout`), so the default is more.
    function_timeout: float = 12
    #: The request headers that go to the sidecar. The app can read only these headers. The
    #: config keeps the names in lower case.
    forward_headers: tuple[str, ...] = DEFAULT_FORWARD_HEADERS
    #: When the sidecar is not available, send the page with no server HTML. The app then
    #: renders in the browser from the props.
    fallback: bool = True
    #: The tags of the app in the document: `veneer.Assets`, or a mapping with its keys (`styles`,
    #: `scripts`, `head`, `body`). The config keeps them as `Assets`.
    assets: Assets = field(default_factory=Assets)
    #: The `lang` attribute of `<html>` in the document, for example `"en"`. None: no `lang`.
    lang: str | None = None
    #: The id of a `<div>` around the body HTML in the document. None: the body HTML goes
    #: directly in `<body>`, and the root element of the app is `<body>`.
    root_id: str | None = None
    #: A `json.JSONEncoder` subclass for the types in the props that JSON does not know.
    encoder: Encoder = None
    #: The token of the sidecar: the same value as `VENEER_SIDECAR_TOKEN` or `--token-file` of
    #: `veneer-sidecar`. The default is the env var `VENEER_TOKEN`. None (or an empty
    #: `VENEER_TOKEN`) gives no token. `repr()` of the config does not show it.
    token: str | None = field(default_factory=_token, repr=False)

    def __post_init__(self) -> None:
        if isinstance(self.forward_headers, str):
            raise TypeError(
                'forward_headers must be a list of header names, for example ["accept-language"]'
            )
        names = tuple(name.lower() for name in self.forward_headers)
        object.__setattr__(self, "forward_headers", names)
        object.__setattr__(self, "assets", as_assets(self.assets))
        for name in ("lang", "root_id"):
            value = getattr(self, name)
            if value is not None and not isinstance(value, str):
                raise TypeError(f"{name} must be a str or None")

    def client(self) -> Client:
        """The sync client of the sidecar of this config."""
        return Client(
            self.sidecar_url, timeout=self.timeout, encoder=self.encoder, token=self.token
        )

    def document(self, page: Page) -> str:
        """The HTML document of a page (`veneer.document()`) with the options of this config:
        `assets`, `lang`, `root_id` and `encoder`.
        """
        return document(
            page, assets=self.assets, lang=self.lang, root_id=self.root_id, encoder=self.encoder
        )

    def async_client(self) -> AsyncClient:
        """The async client of the sidecar of this config. It needs `veneer-core[async]` (httpx)."""
        from .aio import AsyncClient

        return AsyncClient(
            self.sidecar_url, timeout=self.timeout, encoder=self.encoder, token=self.token
        )


def forwarded_headers(headers: Mapping[str, str], names: Iterable[str]) -> dict[str, str]:
    """The request headers in `names` that the request has, with each name in lower case.

    `headers` must find a lower-case name: for example the headers of a Django or Starlette
    request (they ignore the case), or a dict with lower-case names. No other header goes to the
    sidecar, so the app cannot read a cookie or the authorization of the request.
    """
    forwarded = {}
    for name in names:
        key = name.lower()
        value = headers.get(key)
        if value is not None:
            forwarded[key] = value
    return forwarded
