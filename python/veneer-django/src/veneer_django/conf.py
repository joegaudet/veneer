"""The settings of Veneer: the Django setting `VENEER`, merged with the defaults.

The default URL of the render sidecar (`DEFAULT_SIDECAR_URL`) and the default forwarded headers
come from the core package (`veneer`). The env var `VENEER_URL` replaces the URL, and the env var
`VENEER_TOKEN` gives the default token.
"""

from __future__ import annotations

import os
from typing import Any

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from veneer import DEFAULT_FORWARD_HEADERS, DEFAULT_SIDECAR_URL

DEFAULTS: dict[str, Any] = {
    # The URL of the render sidecar. Use a private address, and give the sidecar a token.
    "SIDECAR_URL": DEFAULT_SIDECAR_URL,
    # The token of the sidecar: the same value as VENEER_SIDECAR_TOKEN or --token-file of
    # veneer-sidecar. Each request then has the header "Authorization: Bearer TOKEN". None gives
    # no token. The debug page of Django hides a key with "TOKEN" in its name.
    "TOKEN": None,
    # The time, in seconds, to wait for the sidecar.
    "TIMEOUT": 2,
    # The request headers that go to the sidecar. The app can read only these headers.
    "FORWARD_HEADERS": list(DEFAULT_FORWARD_HEADERS),
    # When the sidecar is not available, send the page with no server HTML. The app then
    # renders in the browser from the props.
    "FALLBACK": True,
    # The template of the page.
    "TEMPLATE": "veneer/page.html",
    # The path of the JS manifest (`veneer manifest <module> --runtime js`): the server
    # functions that the sidecar runs. The app reads it at boot. None: no JS functions.
    "JS_FUNCTIONS_MANIFEST": None,
    # The context of a JS function: a callable, or the dotted path of a callable, that gets the
    # request and gives a JSON object, for example {"user": request.user.pk}. None gives {}.
    "FUNCTION_CONTEXT": None,
    # The time, in seconds, to wait for the sidecar for a call of a JS function. The sidecar
    # stops a function after 10 s, so the default is more.
    "FUNCTION_TIMEOUT": 12,
}


def veneer_settings() -> dict[str, Any]:
    """Returns the settings of Veneer: the defaults, then `VENEER_URL` and `VENEER_TOKEN`, then
    `settings.VENEER`.

    Each call reads the settings again, so `override_settings` has an effect in a test.
    """
    values = {
        **DEFAULTS,
        "SIDECAR_URL": os.environ.get("VENEER_URL") or DEFAULT_SIDECAR_URL,
        "TOKEN": os.environ.get("VENEER_TOKEN") or None,
    }
    configured = getattr(settings, "VENEER", None) or {}
    unknown = sorted(set(configured) - set(DEFAULTS))
    if unknown:
        raise ImproperlyConfigured(
            f"VENEER has no key {', '.join(unknown)}. The keys are {', '.join(DEFAULTS)}."
        )
    values.update(configured)
    return values
