"""The state script and the markup of an island as `Markup`, for a Jinja template.

The core package (`veneer.state_script`, `veneer.island_markup`) writes the bytes. This module
encodes the values with `jsonable_encoder` of FastAPI, as `render()` and `island()` encode the
props, and gives the result as `Markup`, so Jinja does not escape it.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

import veneer
from fastapi.encoders import jsonable_encoder
from markupsafe import Markup

__all__ = ["island_markup", "state_script"]


def state_script(state: Mapping[str, Any]) -> Markup:
    """The state as a `<script type="application/json" id="veneer-state">` tag, as `Markup`.

    `state` is `{"url": ..., "props": ...}`. The props can have Pydantic models, dates and UUIDs:
    `jsonable_encoder` encodes them. The tag has the bytes of `veneer.state_script()`, so it is
    byte-identical to the tag of `stateScript()` in `@veneer-ts/ssr` (see `veneer.state_script()`
    for the two differences that are possible).
    """
    return Markup(veneer.state_script(jsonable_encoder(state)))


def island_markup(name: str, props: Any, body: str) -> Markup:
    """The markup of an island with no sidecar, as `Markup`: `veneer.island_markup()` with the
    props through `jsonable_encoder`.

    `name` must match `veneer.ISLAND_NAME`. `props` is a dict or a Pydantic model. `body` is the
    HTML of the component, or `""`. Raises `ValueError` for a bad name, and `TypeError` for props
    that are not a JSON object or a body that is not a str.
    """
    return Markup(veneer.island_markup(name, jsonable_encoder(props), body))
