"""`render()`: renders a page of the Ember app with the sidecar, as a response of FastAPI.
`island()`: renders one island (one Ember component) for a page of FastAPI.

The core package (`veneer`) does the render and the fallback, with its async client: the event
loop does not stop while the sidecar renders.
"""

from __future__ import annotations

import logging
from typing import Any

import veneer
import veneer.asgi
from fastapi import HTTPException, Request
from fastapi.encoders import jsonable_encoder
from markupsafe import Markup
from starlette.responses import HTMLResponse, RedirectResponse, Response
from veneer import Config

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
) -> Response:
    """Renders the page of the request with the Ember app, through the render sidecar.

    - `props` is the data for the page: a dict or a Pydantic model. The app reads it on the
      server and in the browser, so it does not fetch the data again. The props are public in
      the page source.
    - `status` replaces the status of the sidecar, for example 404.
    - `config` replaces the config of the app (`app.state.veneer`).

    Returns an `HTMLResponse` with the document of `veneer.document()` and the options of the
    config (`assets`, `lang`, `root_id`), and the headers of the render result. A redirect of
    the app gives a `RedirectResponse` (302). A request URL that is not a path on this site,
    such as `//host/x`, raises `HTTPException(404)`. When the sidecar is not available and
    `config.fallback` is true, the page has no server HTML: the app renders in the browser from
    the props in the state script, and a warning goes to the logger `veneer_fastapi`.

    A request with `Accept: application/vnd.veneer.props+json` gets the state of the page as
    JSON (`veneer.props_answer()`), with no render: the status is `status` or 200. The HTML answer
    has `Vary: Accept`.

    The `veneer-form` cookie of a failed form post goes into the render request and the state as
    `form`, and the page or the props answer deletes the cookie (also a bad one; a redirect keeps
    it).

    Raises `RenderError` when the sidecar refuses the request, `Unavailable` when the sidecar is
    not available and the fallback is off, and `UnsafeRedirect` for a redirect that is not a
    path.
    """
    config = config_for(request, config)
    props = props_of(props)
    url = veneer.asgi.request_url(request.scope)
    if not veneer.is_path(url):
        raise HTTPException(status_code=404, detail="the URL is not a path on this site")
    form, delete = veneer.asgi.form_state(request.scope)
    if veneer.wants_props(request.headers.get("accept")):
        # A content-type in `headers` stays (`Response.init_headers`, starlette/responses.py).
        state = veneer.page_state({"url": url, "props": props}, form=form)
        answer = veneer.props_answer(state, status, config.encoder)
        response = Response(answer.body, status_code=answer.status, headers=answer.headers)
        return _with(response, delete)
    page = await veneer.render_page_async(
        config.async_client(),
        url,
        props,
        headers=veneer.forwarded_headers(request.headers, config.forward_headers),
        fallback=config.fallback,
        logger=logger,
        form=form,
    )
    headers = veneer.response_headers(page)
    if page.location is not None:
        return RedirectResponse(page.location, status_code=302, headers=headers)
    response = HTMLResponse(
        config.document(page),
        status_code=page.status if status is None else status,
        headers=veneer.vary_accept(headers),
    )
    return _with(response, delete)


def _with(response: Response, headers: list[tuple[str, str]]) -> Response:
    # `append`, not a key of the dict: a Set-Cookie header of the sidecar stays.
    for name, value in headers:
        response.headers.append(name, value)
    return response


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
