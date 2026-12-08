"""`render()`: the view helper that renders a page of the Ember app with the sidecar.
`island()`: the helper that renders one island (one Ember component) for a Django page.

The core package (`veneer.render_page`, `veneer.render_island`) does the render and the
fallback. This module gives the Django request, response and template.
"""

from __future__ import annotations

import logging
from collections.abc import Mapping
from typing import Any

import veneer
from django import shortcuts
from django.core.exceptions import DisallowedRedirect
from django.core.serializers.json import DjangoJSONEncoder
from django.http import Http404, HttpRequest, HttpResponse, HttpResponseRedirect
from django.middleware.csrf import get_token
from django.utils.cache import patch_vary_headers
from django.utils.safestring import SafeString, mark_safe

from . import client
from .conf import veneer_settings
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
    browser from the props in the state script. The HTML answer has `Vary: Accept`.

    A request with `Accept: application/vnd.veneer.props+json` gets the state of the page as
    JSON (`veneer.props_answer()`), with the CSRF token and no render: the status is `status` or
    200.
    """
    config = veneer_settings()
    if props is None:
        props = {}
    if not isinstance(props, Mapping):
        raise TypeError("props must be a mapping, for example a dict")
    url = request.get_full_path()
    if not veneer.is_path(url):
        raise Http404("the URL is not a path on this site")
    template = template_name or config["TEMPLATE"]

    if veneer.wants_props(request.headers.get("Accept")):
        state = _state(request, {"url": url, "props": dict(props)})
        answer = veneer.props_answer(state, status, DjangoJSONEncoder)
        response = HttpResponse(answer.body, status=answer.status)
        for name, value in answer.headers.items():
            response[name] = value
        return response

    try:
        page = veneer.render_page(
            client.from_settings(),
            url,
            props,
            headers=veneer.forwarded_headers(request.headers, config["FORWARD_HEADERS"]),
            fallback=config["FALLBACK"],
            logger=logger,
        )
    except veneer.UnsafeRedirect as error:
        raise DisallowedRedirect(str(error)) from error

    if page.location is not None:
        response: HttpResponse = HttpResponseRedirect(page.location)
    else:
        page_status = page.status if status is None else status
        response = _page(request, template, context, page.head, page.body, page.state, page_status)
    for name, value in page.headers.items():
        response[name] = value
    if page.location is None:
        # https://docs.djangoproject.com/en/stable/ref/utils/#django.utils.cache.patch_vary_headers
        patch_vary_headers(response, ("Accept",))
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
    html = veneer.render_island(
        client.from_settings(),
        name,
        props,
        headers=veneer.forwarded_headers(request.headers, config["FORWARD_HEADERS"]),
        fallback=config["FALLBACK"],
        logger=logger,
    )
    return mark_safe(html)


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
        "veneer_state": state_script(_state(request, state)),
    }
    return shortcuts.render(request, template_name, values, status=status)


def _state(request: HttpRequest, state: Mapping[str, Any]) -> dict[str, Any]:
    # The client sends the CSRF token in the X-CSRF-Token header of a server function call.
    return {**state, "csrf": get_token(request)}
