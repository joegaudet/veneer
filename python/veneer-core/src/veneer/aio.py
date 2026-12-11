"""The async client of the render sidecar. It uses httpx: install `veneer-core[async]`.

An async route (FastAPI, Starlette, plain ASGI) awaits the sidecar with this client, so the
event loop does not stop while the sidecar renders. The methods are the methods of the sync
client (`veneer.Client`), with the same errors.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

import httpx

from .client import (
    DEFAULT_SIDECAR_URL,
    Result,
    auth_headers,
    check_answer,
    endpoint,
    island_payload,
    no_answer,
    parse_island,
    parse_result,
    render_payload,
)
from .errors import Unavailable
from .state import Encoder, to_json
from .tracecontext import trace_headers


class AsyncClient:
    """The async client of the sidecar at `url`. See `veneer.Client` for the arguments.

    Each call opens a new connection, as the sync client does. The client does not use the
    proxy of the env vars (`HTTP_PROXY`).
    """

    def __init__(
        self,
        url: str = DEFAULT_SIDECAR_URL,
        *,
        timeout: float = 2,
        encoder: Encoder = None,
        token: str | None = None,
    ) -> None:
        self.url = url
        self.timeout = timeout
        self.encoder = encoder
        self._headers = auth_headers(token)

    async def render(
        self,
        url: str,
        headers: Mapping[str, str] | None = None,
        props: Mapping[str, Any] | None = None,
        *,
        csrf: Mapping[str, str] | None = None,
        form: Mapping[str, Any] | None = None,
    ) -> Result:
        """Renders the page at `url` with the sidecar. See `veneer.Client.render()`."""
        payload = render_payload(url, headers, props, csrf, form)
        return parse_result(await self._post("/render", payload))

    async def island(
        self,
        name: str,
        props: Mapping[str, Any] | None = None,
        headers: Mapping[str, str] | None = None,
    ) -> str:
        """Renders one island with the sidecar. See `veneer.Client.island()`."""
        return parse_island(await self._post("/island", island_payload(name, props, headers)))

    async def healthy(self) -> bool:
        """True when the sidecar answers `GET /health` with 200. This method does not raise."""
        try:
            status, _body = await self._send("GET", "/health", None)
        except Unavailable:
            return False
        return status == 200

    async def _post(self, path: str, payload: Mapping[str, Any]) -> str:
        data = to_json(payload, self.encoder).encode("utf-8")
        status, body = await self._send("POST", path, data)
        return check_answer(status, body.decode("utf-8", "replace"), has_token=bool(self._headers))

    async def function(self, body: bytes) -> tuple[int, bytes]:
        """Posts a call of a JS function to `POST /function` of the sidecar. See
        `veneer.Client.function()`.
        """
        return await self._send("POST", "/function", body)

    async def _send(self, method: str, path: str, data: bytes | None) -> tuple[int, bytes]:
        """Sends the request. Returns the status and the body bytes. Raises `Unavailable` when
        there is no answer.
        """
        url = endpoint(self.url, path)
        headers = dict(self._headers)
        if data is not None:
            # The trace context of the host, for each render, island and function call.
            headers = {**trace_headers(), **headers}
            headers.update({"content-type": "application/json", "accept": "application/json"})
        try:
            async with httpx.AsyncClient(timeout=self.timeout, trust_env=False) as http:
                response = await http.request(method, url, content=data, headers=headers)
        except httpx.TimeoutException as error:
            raise no_answer(url, self.timeout, TimeoutError()) from error
        except httpx.TransportError as error:
            raise no_answer(url, self.timeout, error) from error
        return response.status_code, response.content
