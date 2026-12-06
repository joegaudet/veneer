"""`render()`: renders a page of the Ember app with the sidecar, as a response of FastAPI, in
the document of the core package or in a Jinja template of the app.
`island()`: renders one island (one Ember component) for a page of FastAPI.

The core package (`veneer`) does the render and the fallback, with its async client: the event
loop does not stop while the sidecar renders.
"""

from __future__ import annotations

import logging
from collections.abc import Mapping
from typing import Any

import veneer
import veneer.asgi
from fastapi import HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.templating import Jinja2Templates
from markupsafe import Markup
from starlette.responses import HTMLResponse, RedirectResponse, Response
from veneer import Config

from .markup import state_script

logger = logging.getLogger("veneer_fastapi")


def config_for(request: Request, config: Config | None = None) -> Config:
    """The config of the request: the `config` argument, then `app.state.veneer` of the app of
    the request, then `veneer.Config()` (the defaults and the env var `VENEER_URL`).
    """
    if config is not None:
        return config
    app = request.scope.get("app")
    configured = getattr(app.state, "veneer", None) if app is not None else None
    if configured is None:
        return Config()
    if not isinstance(configured, Config):
        raise TypeError(
            "app.state.veneer must be a veneer.Config, for example "
            'veneer.Config(sidecar_url="http://127.0.0.1:4300")'
        )
    return configured


def props_of(props: Any) -> dict[str, Any]:
    """The props as a JSON object. `jsonable_encoder` of FastAPI encodes them, as it encodes a
    JSON response: a Pydantic model becomes an object, and a date or a UUID becomes a string.
    Raises `TypeError` when the result is not an object.
    """
    if props is None:
        return {}
    value = jsonable_encoder(props)
    if not isinstance(value, dict):
        raise TypeError("props must be a mapping or a model (a JSON object), for example a dict")
    return value


async def render(
    request: Request,
    props: Any = None,
    *,
    status: int | None = None,
    config: Config | None = None,
    templates: Jinja2Templates | None = None,
    template_name: str | None = None,
    context: Mapping[str, Any] | None = None,
) -> Response:
    """Renders the page of the request with the Ember app, through the render sidecar.

    - `props` is the data for the page: a dict or a Pydantic model. The app reads it on the
      server and in the browser, so it does not fetch the data again. The props are public in
      the page source.
    - `status` replaces the status of the sidecar, for example 404.
    - `config` replaces the config of the app (`app.state.veneer`).
    - `templates` and `template_name` render the page in a Jinja template of the app, with
      `templates.TemplateResponse`. Give the two, or neither. `context` adds values to the
      context of the template. The template gets `veneer_head`, `veneer_body` and
      `veneer_state` as `Markup`. These three names replace the same names in `context`.

    Returns an `HTMLResponse` with the document of `veneer.document()` and the options of the
    config (`assets`, `lang`, `root_id`), or the response of the template, and the headers of
    the render result. A redirect of
    the app gives a `RedirectResponse` (302). A request URL that is not a path on this site,
    such as `//host/x`, raises `HTTPException(404)`. When the sidecar is not available and
    `config.fallback` is true, the page has no server HTML: the app renders in the browser from
    the props in the state script, and a warning goes to the logger `veneer_fastapi`.

    Raises `RenderError` when the sidecar refuses the request, `Unavailable` when the sidecar is
    not available and the fallback is off, and `UnsafeRedirect` for a redirect that is not a
    path.
    """
    if (templates is None) != (template_name is None) or (
        context is not None and templates is None
    ):
        raise TypeError(
            "give template_name and templates together, for example "
            'templates=Jinja2Templates(directory="templates"), template_name="page.html"'
        )
    config = config_for(request, config)
    props = props_of(props)
    url = veneer.asgi.request_url(request.scope)
    if not veneer.is_path(url):
        raise HTTPException(status_code=404, detail="the URL is not a path on this site")
    page = await veneer.render_page_async(
        config.async_client(),
        url,
        props,
        headers=veneer.forwarded_headers(request.headers, config.forward_headers),
        fallback=config.fallback,
        logger=logger,
    )
    headers = veneer.response_headers(page)
    if page.location is not None:
        return RedirectResponse(page.location, status_code=302, headers=headers)
    page_status = page.status if status is None else status
    if templates is not None and template_name is not None:
        values = {
            **(context or {}),
            "veneer_head": Markup(page.head),
            "veneer_body": Markup(page.body),
            "veneer_state": state_script(page.state),
        }
        return templates.TemplateResponse(
            request, template_name, values, status_code=page_status, headers=headers
        )
    return HTMLResponse(config.document(page), status_code=page_status, headers=headers)


async def island(
    request: Request,
    name: str,
    props: Any = None,
    *,
    config: Config | None = None,
) -> Markup:
    """Renders one island with the sidecar, and returns its markup as safe HTML (`Markup`) for a
    Jinja template.

    - `name` is the name of the island in the sidecar module, for example `"PostCard"`. It must
      match `veneer.ISLAND_NAME`.
    - `props` is a dict or a Pydantic model: the args of the component. `jsonable_encoder`
      encodes it. The props are public in the page source.

    The sidecar gets the forwarded headers of the request. When the sidecar is not available
    and `config.fallback` is true, the markup has an empty body and a warning goes to the logger
    `veneer_fastapi`: the island then renders in the browser only. When the sidecar refuses the
    request (4xx), for example for an unknown island, `RenderError` goes up.
    """
    config = config_for(request, config)
    html = await veneer.render_island_async(
        config.async_client(),
        name,
        props_of(props),
        headers=veneer.forwarded_headers(request.headers, config.forward_headers),
        fallback=config.fallback,
        logger=logger,
    )
    return Markup(html)


def island_sync(
    request: Request,
    name: str,
    props: Any = None,
    *,
    config: Config | None = None,
) -> Markup:
    """`island()` with the sync client. The Jinja global uses it in a template that is not
    async. It blocks the thread until the sidecar answers.
    """
    config = config_for(request, config)
    html = veneer.render_island(
        config.client(),
        name,
        props_of(props),
        headers=veneer.forwarded_headers(request.headers, config.forward_headers),
        fallback=config.fallback,
        logger=logger,
    )
    return Markup(html)
