"""Server functions on FastAPI: `functions.function`, `functions.refresh()` and
`functions.router()`.

```python
from veneer_fastapi import functions

@functions.function
async def create_comment(args: NewComment, user: User = Depends(current_user)) -> CommentOut:
    functions.refresh()
    return CommentOut(...)

app.include_router(functions.router(allowed_origins=["https://blog.example"]))
```

A function of the JS manifest (`functions.load_js_manifest(path)`) goes to the sidecar of the
`config` of `router()`, with the context that its `context(request)` gives.

The core package (`veneer.functions`) does the checks and the answers. Each function gets one
route, so FastAPI gives it its dependencies. The route class does each check before FastAPI
solves the dependencies, so a dependency runs only for a call that passed the checks. See
https://fastapi.tiangolo.com/how-to/custom-request-and-route/ for a custom `APIRoute`.
"""

from __future__ import annotations

import inspect
import typing
from collections.abc import Callable, Coroutine, Iterable
from contextvars import ContextVar
from dataclasses import replace
from typing import Any

import veneer.asgi
from fastapi import APIRouter, Request, Response
from fastapi.routing import APIRoute
from starlette.concurrency import run_in_threadpool
from veneer import Config
from veneer import functions as fn
from veneer.functions import Context, Entry, Functions
from veneer.functions.form import is_form

#: The refresh flag of the call that runs now: a list, so a sync function in a thread of the
#: threadpool (which runs in a copy of the context) sets the same flag.
_refresh: ContextVar[list[bool]] = ContextVar("veneer_refresh")


def _response(answer: fn.Answer) -> Response:
    # A content-type in `headers` stays (`Response.init_headers`, starlette/responses.py).
    return Response(answer.body, status_code=answer.status, headers=dict(answer.headers))


class _Route(APIRoute):
    """A route of a server function. `router()` makes a subclass with the registry and the
    allowed origins.
    """

    registry: Functions
    allowed_origins: tuple[str, ...] = ()

    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handler = super().get_route_handler()
        name = getattr(self.endpoint, "veneer_name", None)

        async def checked(request: Request) -> Response:
            site = veneer.asgi.site(request.scope)
            path_name = name or request.path_params.get("name", "")
            if is_form(request.headers.get("content-type")):
                return await form_post(request, site, path_name)
            if not fn.origin_host_check(request.headers, site, self.allowed_origins):
                return _response(fn.FORBIDDEN)
            entry = fn.lookup(self.registry, path_name, request.headers.get("content-type"))
            if isinstance(entry, fn.Answer):
                return _response(entry)
            body = await veneer.asgi.read_body(request.receive, fn.MAX_BODY_BYTES)
            args = fn.read_args(entry, body)
            if isinstance(args, fn.Answer):
                return _response(args)
            request.state.veneer_args = args
            return await handler(request)

        async def form_post(request: Request, site: str, path_name: str) -> Response:
            # The checks and the answers of a form post of `veneer.wsgi.functions()`.
            if not fn.origin_allowed(request.headers.get("origin"), site, self.allowed_origins):
                return _response(fn.FORBIDDEN)
            body = await veneer.asgi.read_body(request.receive, fn.MAX_BODY_BYTES)
            fields = fn.form_fields(body)
            if isinstance(fields, fn.Answer):
                return _response(fields)
            entry = fn.form_entry(self.registry, path_name)
            if isinstance(entry, fn.Answer):
                return _response(entry)
            args = fn.read_form_args(entry, fields)
            if isinstance(args, fn.Answer):
                answer = args
            else:
                request.state.veneer_args = args
                ran = await handler(request)
                answer = fn.Answer(ran.status_code, bytes(ran.body))
            js = request.headers.get("veneer-function") == "1"
            secure = request.url.scheme == "https"
            return _response(fn.form_answer(entry, fields, answer, js=js, secure=secure))

        return checked


def _endpoint(entry: Entry) -> Callable[..., Any]:
    """The endpoint of one function: the parameters of the function with no `args`, so FastAPI
    solves its dependencies, and the request, which has the checked args.
    """
    hints = typing.get_type_hints(entry.fn, include_extras=True)
    keyword = inspect.Parameter.KEYWORD_ONLY
    params = [
        param.replace(kind=keyword, annotation=hints.get(param.name, param.annotation))
        for param in inspect.signature(entry.fn).parameters.values()
        if param.name != "args"
    ]
    params.append(inspect.Parameter("veneer_request", keyword, annotation=Request))

    async def endpoint(veneer_request: Request, **values: Any) -> Response:
        if entry.model is not None:
            values["args"] = veneer_request.state.veneer_args
        flag = [False]
        token = _refresh.set(flag)
        try:
            if entry.is_async:
                value = await entry.fn(**values)
            else:
                value = await run_in_threadpool(entry.fn, **values)
        except Exception:
            fn.logger.exception("the server function %s failed", entry.name)
            return _response(fn.FAILED)
        finally:
            _refresh.reset(token)
        return _response(fn.finish(entry, value, flag[0]))

    endpoint.__signature__ = inspect.Signature(params)
    endpoint.veneer_name = entry.name
    return endpoint


def _js_endpoint(entry: Entry, client: Any, context: Context | None) -> Callable[..., Any]:
    """The endpoint of one function of the JS manifest: the forward to the sidecar."""

    async def endpoint(veneer_request: Request) -> Response:
        args = veneer_request.state.veneer_args
        return _response(await fn.forward_async(client, entry, args, context, veneer_request))

    endpoint.veneer_name = entry.name
    return endpoint


async def _not_declared(name: str) -> Response:
    return _response(fn.NOT_FOUND)


class FastAPIFunctions(Functions):
    """The server functions of a FastAPI app. A function has an `args` parameter with a
    Pydantic model (or none), and other parameters with `Depends`, as an endpoint has.
    """

    def refresh(self, target: Any = None) -> None:
        """Asks the client to get the props of the page again after the call. It needs no
        argument: it finds the call that runs now.
        """
        try:
            _refresh.get()[0] = True
        except LookupError:
            raise RuntimeError("functions.refresh() runs only in a server function") from None

    def router(
        self,
        *,
        allowed_origins: Iterable[str] = (),
        config: Config | None = None,
        context: Context | None = None,
    ) -> APIRouter:
        """A router with `POST /_veneer/fn/<name>` for each declared function. The Origin must
        be the site of the request or one of `allowed_origins`, and the header
        `Veneer-Function: 1` is necessary: a call with no Origin gets 403. A form post
        (`application/x-www-form-urlencoded`) needs the Origin and not the header, and gets the
        answers of a form post of `veneer.wsgi.functions()`: 303 with no `Veneer-Function: 1`.
        Declare the functions, and load the JS manifest, before you call this method.

        A function of the JS manifest goes to the sidecar of `config` (its `sidecar_url`, its
        `token` and its `function_timeout`; the default is `Config()`). `context(request)`
        gives its context: a JSON object. It can be a sync or an async function. With no
        `context`, the context is `{}`.
        """
        attributes = {"registry": self, "allowed_origins": tuple(allowed_origins)}
        router = APIRouter(route_class=type("VeneerRoute", (_Route,), attributes))
        config = config or Config()
        client = replace(config, timeout=config.function_timeout).async_client()
        for entry in self.entries.values():
            path = fn.PREFIX + entry.name
            endpoint = (
                _js_endpoint(entry, client, context) if entry.runtime == "js" else _endpoint(entry)
            )
            router.add_api_route(path, endpoint, methods=["POST"], include_in_schema=False)
        catch_all = fn.PREFIX + "{name:path}"
        router.add_api_route(catch_all, _not_declared, methods=["POST"], include_in_schema=False)
        return router


#: The server functions of the app.
functions = FastAPIFunctions()
