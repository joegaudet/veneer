"""The markup of an island: one Ember component that a Django page renders on the server and that
the browser boots with `bootIslands()` of `@veneer-ts/ember`.

The core package (`veneer.island_markup`) writes the markup. This module gives it as safe HTML
for a template, with `DjangoJSONEncoder`.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

import veneer
from django.core.serializers.json import DjangoJSONEncoder
from django.utils.safestring import SafeString, mark_safe
from veneer.islands import ISLAND_NAME, island_name, island_props

__all__ = ["ISLAND_NAME", "island_markup", "island_name", "island_props"]


def island_markup(name: str, props: Mapping[str, Any], body: str) -> SafeString:
    """The markup of an island, as safe HTML:

    `<div data-veneer-island="NAME"><script type="application/json" data-veneer-props>PROPS
    </script><div data-veneer-root>BODY</div></div>` (one line).

    - `name` is the name of the island, for example `"PostCard"`. It must match `ISLAND_NAME`.
    - `props` is a mapping. `DjangoJSONEncoder` encodes it, with the escapes of the state script.
    - `body` is the HTML of the component from the sidecar, or `""` in the fallback. The markup
      has it as it is.

    For strings, integers, booleans, null, arrays and objects, the markup is byte-identical to
    the markup of `islandMarkup()` in `@veneer-ts/ssr` (see `state_script()` for the two
    differences that are possible). Raises `ValueError` for a bad name or a value that is not
    JSON, and `TypeError` for props that are not a mapping or a body that is not a str.
    """
    return mark_safe(veneer.island_markup(name, props, body, DjangoJSONEncoder))
