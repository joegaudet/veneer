"""The markup of an island: one Ember component that a page of the host renders on the server
and that the browser boots with `bootIslands()` of `@veneer-ts/ember`.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from typing import Any

from .state import Encoder, script_json

#: The form of the name of an island. The name goes into the markup with no escape, so each
#: other name is an error. It is the same pattern as in `islandMarkup()` of `@veneer-ts/ssr`.
#: Use `fullmatch`: `$` of Python also matches before a newline at the end.
ISLAND_NAME = re.compile(r"[A-Za-z][A-Za-z0-9_.-]*")


def island_name(name: Any) -> str:
    """Returns the name. Raises `ValueError` when it is not a str that matches `ISLAND_NAME`."""
    if not isinstance(name, str) or not ISLAND_NAME.fullmatch(name):
        raise ValueError(
            "the name of an island must match /^[A-Za-z][A-Za-z0-9_.-]*$/, "
            f'for example "PostCard". The name is {name!r}.'
        )
    return name


def island_props(props: Any) -> dict[str, Any]:
    """Returns the props as a dict. Raises `TypeError` when they are not a mapping."""
    if not isinstance(props, Mapping):
        raise TypeError(
            "the props of an island must be a mapping (a JSON object), for example a dict"
        )
    return dict(props)


def island_markup(name: str, props: Mapping[str, Any], body: str, encoder: Encoder = None) -> str:
    """The markup of an island:

    `<div data-veneer-island="NAME"><script type="application/json" data-veneer-props>PROPS
    </script><div data-veneer-root>BODY</div></div>` (one line).

    - `name` is the name of the island, for example `"PostCard"`. It must match `ISLAND_NAME`.
    - `props` is a mapping. It is JSON with the escapes of the state script. `encoder` is a
      `json.JSONEncoder` subclass for the types that JSON does not know.
    - `body` is the HTML of the component from the sidecar, or `""` in the fallback. The markup
      has it as it is.

    For strings, integers, booleans, null, arrays and objects, the markup is byte-identical to
    the markup of `islandMarkup()` in `@veneer-ts/ssr` (see `state_script()` for the two
    differences that are possible). Raises `ValueError` for a bad name or a value that is not
    JSON, and `TypeError` for props that are not a mapping or a body that is not a str.
    """
    name = island_name(name)
    props = island_props(props)
    if not isinstance(body, str):
        raise TypeError("the body of an island must be a str")
    return (
        f'<div data-veneer-island="{name}">'
        f'<script type="application/json" data-veneer-props>{script_json(props, encoder)}</script>'
        f"<div data-veneer-root>{body}</div></div>"
    )
