"""`render()`: the view helper that renders a page of the Ember app with the sidecar.
`island()`: the helper that renders one island (one Ember component) for a Django page.
"""

from __future__ import annotations

import logging
from collections.abc import Iterable, Mapping
from typing import Any

from django import shortcuts
from django.core.exceptions import DisallowedRedirect
from django.http import Http404, HttpRequest, HttpResponse, HttpResponseRedirect
from django.utils.safestring import SafeString, mark_safe

from . import client
from .conf import veneer_settings
from .islands import island_markup, island_name, island_props
from .state import state_script

logger = logging.getLogger("veneer_django")


def render(
    request: HttpRequest,
    props: Mapping[str, Any] | None = None,
    *,
    status: int | None = None,
    template_name: str | None = None,
    context: Mapping[str, Any] | None = None,
) -> HttpResponse:
    """Renders the page of the request with the Ember app, through the render sidecar.

    - `props` is the data for the page. The app reads it on the server and in the browser, so
      it does not fetch the data again. The props are public in the page source.
    - `status` replaces the status of the sidecar, for example 404.
    - `template_name` replaces the setting `TEMPLATE`. `context` adds values to the context of
      the template. The template gets `veneer_head`, `veneer_body` and `veneer_state` as safe
      HTML. These three names replace the same names in `context`.

    A redirect of the app (status 302) gives an `HttpResponseRedirect`. When the sidecar is not
    available and `FALLBACK` is true, the page has no server HTML: the app renders in the
    browser from the props in the state script.
    """
    config = veneer_settings()
    if props is None:
        props = {}
    if not isinstance(props, Mapping):
        raise TypeError("props must be a mapping, for example a dict")
    props = dict(props)
    url = request.get_full_path()
    if not _is_path(url):
        raise Http404("the URL is not a path on this site")
    template = template_name or config["TEMPLATE"]

    try:
        result = client.render(url, _forward(request, config["FORWARD_HEADERS"]), props)
    except client.Unavailable as error:
        if not config["FALLBACK"]:
            raise
        logger.warning("%s. The page renders in the browser (FALLBACK).", error)
        state = {"url": url, "props": props}
        return _page(request, template, context, "", "", state, 200 if status is None else status)

    if result.status == 302:
        location = result.headers.get("location", "")
        if not _is_path(location):
            raise DisallowedRedirect(
                f"the sidecar sent a redirect that is not a path: {location!r}"
            )
        response: HttpResponse = HttpResponseRedirect(location)
    else:
        page_status = result.status if status is None else status
        response = _page(
            request, template, context, result.head, result.body, result.state, page_status
        )
    for name, value in result.headers.items():
        if name != "location":
            response[name] = value
    return response


def island(
    request: HttpRequest,
    name: str,
    props: Mapping[str, Any] | None = None,
) -> SafeString:
    """Renders one island with the sidecar, and returns its markup as safe HTML for a template.

    - `name` is the name of the island in the sidecar module, for example `"PostCard"`. It must
      match `ISLAND_NAME`.
    - `props` is a mapping: the args of the component. `DjangoJSONEncoder` encodes it. The props
      are public in the page source.

    The sidecar gets the `FORWARD_HEADERS` of the request. When the sidecar is not available and
    `FALLBACK` is true, the markup has an empty body and a warning goes to the logger
    `veneer_django`: the island then renders in the browser only. When the sidecar refuses the
    request (4xx), for example for an unknown island, `RenderError` goes up.
    """
    config = veneer_settings()
    name = island_name(name)
    props = island_props({} if props is None else props)
    try:
        html = client.island(name, props, _forward(request, config["FORWARD_HEADERS"]))
    except client.Unavailable as error:
        if not config["FALLBACK"]:
            raise
        logger.warning("%s. The island %s renders in the browser (FALLBACK).", error, name)
        return island_markup(name, props, "")
    return mark_safe(html)


def _is_path(url: str) -> bool:
    """A path on this site: it starts with one `/`, and it has no space, no control character
    and no backslash. A browser reads `//host` and `/\\host` as a URL of a different host.
    """
    return (
        url.startswith("/")
        and not url.startswith("//")
        and "\\" not in url
        and not any(char.isspace() or char < " " or char == "\x7f" for char in url)
    )


def _forward(request: HttpRequest, names: Iterable[str]) -> dict[str, str]:
    """The request headers in `names` that the request has, with each name in lower case."""
    headers = {}
    for name in names:
        value = request.headers.get(name)
        if value is not None:
            headers[name.lower()] = value
    return headers


def _page(
    request: HttpRequest,
    template_name: str,
    context: Mapping[str, Any] | None,
    head: str,
    body: str,
    state: Mapping[str, Any],
    status: int,
) -> HttpResponse:
    values = {
        **(context or {}),
        "veneer_head": mark_safe(head),
        "veneer_body": mark_safe(body),
        "veneer_state": state_script(state),
    }
    return shortcuts.render(request, template_name, values, status=status)
