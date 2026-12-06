"""The state script: the tag that gives the props of the page to the Ember app in the browser.

The core package (`veneer.state_script`) writes the tag. This module gives it as safe HTML for a
template, with `DjangoJSONEncoder`.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

import veneer.state
from django.core.serializers.json import DjangoJSONEncoder
from django.utils.safestring import SafeString, mark_safe
from veneer import STATE_ID

__all__ = ["STATE_ID", "script_json", "state_json", "state_script"]


def state_json(state: Mapping[str, Any]) -> str:
    """The JSON text of the state, as `JSON.stringify` writes it, with the unsafe characters
    escaped. `DjangoJSONEncoder` writes dates, decimals and UUIDs as strings. A float that is
    not finite (NaN, Infinity) is not JSON: this function raises a ValueError for it.
    """
    return script_json(state)


def script_json(value: Any) -> str:
    """The JSON text of a value for a `<script type="application/json">` tag, as
    `JSON.stringify` writes it, with the unsafe characters escaped. The state script and the
    props of an island (`island_markup()`) use it. See `state_json()`.
    """
    return veneer.state.script_json(value, DjangoJSONEncoder)


def state_script(state: Mapping[str, Any]) -> SafeString:
    """The state as a `<script type="application/json" id="veneer-state">` tag for the page.

    `state` is `{"url": ..., "props": ...}`, for example the `state` of a render result. For
    strings, integers, booleans, null, arrays and objects, the tag is byte-identical to the tag
    of `stateScript()` in `@veneer-ts/ssr`. Two differences are possible: Python writes a float
    such as `1.0` as `1.0` (JavaScript writes `1`), and Python keeps the order of the keys of a
    dict (JavaScript puts integer-like keys, such as `"1"`, first). The browser reads the same
    value in each case.
    """
    return mark_safe(veneer.state_script(state, DjangoJSONEncoder))
