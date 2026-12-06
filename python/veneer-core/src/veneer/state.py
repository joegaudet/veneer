"""The state script: the tag that gives the props of the page to the Ember app in the browser."""

from __future__ import annotations

import json
import re
from collections.abc import Mapping
from typing import Any

#: The id of the state script. The `veneer` service of `@veneer-ts/ember` reads this tag.
STATE_ID = "veneer-state"

#: A `json.JSONEncoder` subclass, or None for `json.JSONEncoder`.
Encoder = type[json.JSONEncoder] | None

# The same escapes as `stateScript()` of `@veneer-ts/ssr`: a prop with `</script>` or `<!--`
# cannot end the tag, and U+2028 and U+2029 cannot end a line of script.
_UNSAFE = str.maketrans(
    {
        "<": "\\u003c",
        ">": "\\u003e",
        "&": "\\u0026",
        " ": "\\u2028",
        " ": "\\u2029",
    }
)

# A str of Python keeps a character above U+FFFF as one code point, so each surrogate in a str
# is a lone surrogate. JSON.stringify writes a lone surrogate as an escape in lower case.
_SURROGATE = re.compile("[\ud800-\udfff]")


def to_json(value: Any, encoder: Encoder = None) -> str:
    """The JSON text of a value for the sidecar: compact, and a float that is not finite (NaN,
    Infinity) is an error (ValueError). `encoder` is a `json.JSONEncoder` subclass for the types
    that JSON does not know, for example `DjangoJSONEncoder`. With no encoder, such a type is an
    error (TypeError).
    """
    return json.dumps(value, cls=encoder, separators=(",", ":"), allow_nan=False)


def script_json(value: Any, encoder: Encoder = None) -> str:
    """The JSON text of a value for a `<script type="application/json">` tag, as
    `JSON.stringify` writes it, with the unsafe characters escaped. The state script and the
    props of an island (`island_markup()`) use it. See `to_json()` for `encoder`.
    """
    text = json.dumps(
        value,
        cls=encoder,
        ensure_ascii=False,
        separators=(",", ":"),
        allow_nan=False,
    )
    text = _SURROGATE.sub(lambda match: f"\\u{ord(match.group()):04x}", text)
    return text.translate(_UNSAFE)


def state_script(state: Mapping[str, Any], encoder: Encoder = None) -> str:
    """The state as a `<script type="application/json" id="veneer-state">` tag for the page.

    `state` is `{"url": ..., "props": ...}`, for example the `state` of a render result. For
    strings, integers, booleans, null, arrays and objects, the tag is byte-identical to the tag
    of `stateScript()` in `@veneer-ts/ssr`. Two differences are possible: Python writes a float
    such as `1.0` as `1.0` (JavaScript writes `1`), and Python keeps the order of the keys of a
    dict (JavaScript puts integer-like keys, such as `"1"`, first). The browser reads the same
    value in each case. See `to_json()` for `encoder`.
    """
    return f'<script type="application/json" id="{STATE_ID}">{script_json(state, encoder)}</script>'
