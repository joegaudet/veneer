"""The client of the render sidecar of `@veneer-ts/ssr`.

`render()` posts a render request as JSON to `POST /render` and returns the render result.
`island()` posts an island request to `POST /island` and returns the markup of the island.
`healthy()` calls `GET /health`. The URL and the timeout come from the setting `VENEER`.
"""

from __future__ import annotations

import http.client
import json
import urllib.error
import urllib.request
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from django.core.serializers.json import DjangoJSONEncoder

from .conf import veneer_settings
from .islands import island_name, island_props


class VeneerError(Exception):
    """An error of Veneer. `status` is the HTTP status of the sidecar, or None."""

    def __init__(self, message: str, status: int | None = None) -> None:
        super().__init__(message)
        self.status = status


class Unavailable(VeneerError):
    """The sidecar cannot render the page now: the connection failed, the time limit passed,
    the sidecar answered 5xx, or the answer is not a render result. With `FALLBACK`, the page
    renders in the browser.
    """


class RenderError(VeneerError):
    """The sidecar refused the render request (4xx), for example because the URL is not a path
    on this site. The message is the message of the sidecar. This is an error of the host, so
    there is no fallback.
    """


@dataclass(frozen=True)
class Result:
    """The render result of the sidecar (`RenderResult` in `@veneer-ts/ssr`)."""

    #: The HTTP status of the page. A redirect is 302, with `headers["location"]`.
    status: int
    #: The HTML for the `<head>`: the title and the meta tags.
    head: str
    #: The HTML of the app, for the `<body>`.
    body: str
    #: The headers to add to the response. Each name is in lower case.
    headers: dict[str, str]
    #: `{"url": ..., "props": ...}`. Write it into the page with `state_script()`.
    state: dict[str, Any]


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
    payload = {
        "url": url,
        "headers": dict(headers or {}),
        "props": dict(props) if props is not None else {},
    }
    return _result(_post("/render", payload))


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
    payload = {
        "name": island_name(name),
        "props": island_props({} if props is None else props),
        "headers": dict(headers or {}),
    }
    value = _json(_post("/island", payload))
    if not (
        isinstance(value, dict)
        and type(value.get("status")) is int
        and value["status"] == 200
        and isinstance(value.get("html"), str)
    ):
        raise Unavailable("the answer of the sidecar is not an island result")
    return value["html"]


def healthy() -> bool:
    """True when the sidecar answers `GET /health` with 200. This function does not raise."""
    config = veneer_settings()
    request = urllib.request.Request(_endpoint(config, "/health"), method="GET")
    try:
        status, _text = _send(request, config["TIMEOUT"])
    except Unavailable:
        return False
    return status == 200


def _endpoint(config: Mapping[str, Any], path: str) -> str:
    return str(config["SIDECAR_URL"]).rstrip("/") + path


def _post(path: str, payload: Mapping[str, Any]) -> str:
    """Posts the payload as JSON to `path` of the sidecar. Returns the body of a 2xx answer.
    Raises `RenderError` for a 4xx answer and `Unavailable` for each other failure.
    """
    config = veneer_settings()
    data = json.dumps(payload, cls=DjangoJSONEncoder, separators=(",", ":"), allow_nan=False)
    request = urllib.request.Request(
        _endpoint(config, path),
        data=data.encode("utf-8"),
        headers={"content-type": "application/json", "accept": "application/json"},
        method="POST",
    )
    status, text = _send(request, config["TIMEOUT"])
    if 200 <= status < 300:
        return text
    message = _message(text) or f"the sidecar answered {status}"
    if 400 <= status < 500:
        raise RenderError(message, status)
    raise Unavailable(f"the sidecar answered {status}: {message}", status)


def _send(request: urllib.request.Request, timeout: float) -> tuple[int, str]:
    """Sends the request. Returns the status and the body. Raises `Unavailable` when there is
    no answer.
    """
    # The sidecar is on a private address next to the host. The client does not use the proxy
    # of the env vars (HTTP_PROXY), so a proxy cannot get the props.
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(request, timeout=timeout) as response:
            return response.status, response.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as error:
        # An answer that is not 2xx. The body has the message of the sidecar, if it can be read.
        with error:
            try:
                return error.code, error.read().decode("utf-8", "replace")
            except (OSError, http.client.HTTPException):
                return error.code, ""
    except urllib.error.URLError as error:
        raise _unavailable(request, timeout, error.reason) from error
    except (OSError, http.client.HTTPException) as error:
        raise _unavailable(request, timeout, error) from error


def _unavailable(request: urllib.request.Request, timeout: float, reason: object) -> Unavailable:
    if isinstance(reason, TimeoutError):
        return Unavailable(
            f"the sidecar at {request.full_url} did not answer in time ({timeout} s)"
        )
    return Unavailable(f"the sidecar at {request.full_url} is not available: {reason}")


def _message(text: str) -> str | None:
    """The `error` of a JSON answer of the sidecar, or the text of the answer."""
    try:
        value = json.loads(text)
    except ValueError:
        return text.strip()[:200] or None
    if isinstance(value, dict) and isinstance(value.get("error"), str):
        return value["error"]
    return text.strip()[:200] or None


def _is_text_map(value: Any) -> bool:
    return isinstance(value, dict) and all(isinstance(item, str) for item in value.values())


def _json(text: str) -> Any:
    """The parsed JSON of an answer, or None when the answer is not JSON."""
    try:
        return json.loads(text)
    except ValueError:
        return None


def _result(text: str) -> Result:
    """Reads a render result. Raises `Unavailable` when the answer is not a render result."""
    value = _json(text)
    if not (
        isinstance(value, dict)
        and isinstance(value.get("status"), int)
        and not isinstance(value.get("status"), bool)
        and isinstance(value.get("head"), str)
        and isinstance(value.get("body"), str)
        and _is_text_map(value.get("headers"))
        and isinstance(value.get("state"), dict)
        and isinstance(value["state"].get("url"), str)
        and isinstance(value["state"].get("props"), dict)
    ):
        raise Unavailable("the answer of the sidecar is not a render result")
    return Result(
        status=value["status"],
        head=value["head"],
        body=value["body"],
        headers={name.lower(): header for name, header in value["headers"].items()},
        state=value["state"],
    )
