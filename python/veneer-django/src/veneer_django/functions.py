"""Server functions on Django: `@veneer_django.function`, `veneer_django.refresh(request)` and
`veneer_django.functions_view`.

```python
@veneer_django.function
def create_comment(request, args: NewComment) -> CommentOut:
    veneer_django.refresh(request)
    return CommentOut(...)

urlpatterns = [path("_veneer/fn/<str:name>", veneer_django.functions_view)]
```

The core package (`veneer.functions`) does the checks and the answers. This module adds the
CSRF check of Django. The app config imports the `functions` module of each installed app, so
`manage.py veneer_functions` and the view know each function.
"""

from __future__ import annotations

from typing import Any

from django.conf import settings
from django.http import HttpRequest, HttpResponse, HttpResponseNotAllowed
from django.middleware.csrf import CsrfViewMiddleware
from django.views.decorators.csrf import csrf_exempt
from veneer import functions as fn
from veneer.functions import Functions

#: The server functions of the Django project.
registry = Functions()
function = registry.function
refresh = registry.refresh


def _csrf_passes(request: HttpRequest) -> bool:
    """The checks of `CsrfViewMiddleware`: the Origin, when present (or the Referer of an HTTPS
    request with no Origin), then the token of the `X-CSRF-Token` header. The test client of
    Django turns them off, as for each view, unless `Client(enforce_csrf_checks=True)`.
    See https://docs.djangoproject.com/en/stable/ref/csrf/#how-it-works.
    """
    request.META[settings.CSRF_HEADER_NAME] = request.META.get("HTTP_X_CSRF_TOKEN", "")
    return (
        CsrfViewMiddleware(lambda request: HttpResponse()).process_view(request, None, (), {})
        is None
    )


def _response(answer: fn.Answer) -> HttpResponse:
    response = HttpResponse(answer.body, status=answer.status, content_type="application/json")
    response["Cache-Control"] = "no-store"
    return response


@csrf_exempt  # The view does the CSRF check, so it answers JSON on a refusal.
def functions_view(request: HttpRequest, name: str) -> HttpResponse:
    """Serves `POST <prefix>/<name>`: the Origin and the CSRF token (403), the declared name
    (404), the content type (415), the size (413), the body (400), the args (422), then the
    function, with the request and its args.
    """
    if request.method != "POST":
        return HttpResponseNotAllowed(["POST"])
    if not _csrf_passes(request):
        return _response(fn.FORBIDDEN)
    entry = fn.lookup(registry, name, request.META.get("CONTENT_TYPE"))
    if isinstance(entry, fn.Answer):
        return _response(entry)
    args: Any = fn.read_args(entry, fn.read_limited(request.read))
    if isinstance(args, fn.Answer):
        return _response(args)
    return _response(fn.run(entry, request, args))
