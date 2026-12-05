"""The state script must be byte-identical to `stateScript()` of `@veneer-ts/ssr`.

Each expected string comes from the built package. To make them again, run Node 24 in the root
of the monorepo after `pnpm build`:

    node -e "import('./packages/ssr/dist/index.js').then(m => console.log(JSON.stringify(
      m.stateScript({ url: '/', props: { a: '</script>& ' } }))))"

Use the same `state` value as in the fixture below. JSON.stringify of the output shows each
control character as an escape. The fixtures use only strings, integers, booleans, null, arrays
and objects with no integer-like keys: for these values, JavaScript and Python write the same JSON.
"""

import datetime
import decimal
import uuid

import pytest
from django.utils.safestring import SafeString

from veneer_django import STATE_ID, state_script

OPEN = '<script type="application/json" id="veneer-state">'
CLOSE = "</script>"

FIXTURES = [
    pytest.param(
        {"url": "/", "props": {}},
        OPEN + '{"url":"/","props":{}}' + CLOSE,
        id="empty props",
    ),
    pytest.param(
        {"url": "/", "props": {"a": "</script>& "}},
        OPEN + '{"url":"/","props":{"a":"\\u003c/script\\u003e\\u0026 "}}' + CLOSE,
        id="a prop that tries to end the tag",
    ),
    pytest.param(
        {
            "url": "/posts/1?tab=comments",
            "props": {
                "post": {
                    "id": 1,
                    "title": "Hello",
                    "tags": ["a", "b"],
                    "draft": False,
                    "author": None,
                }
            },
        },
        OPEN
        + '{"url":"/posts/1?tab=comments","props":{"post":{"id":1,"title":"Hello",'
        + '"tags":["a","b"],"draft":false,"author":null}}}'
        + CLOSE,
        id="a post",
    ),
    pytest.param(
        {
            "url": "/x",
            "props": {
                "s": "<!-- a > b && c -->",
                "u": "\u2028\u2029",
                "e": "caf\u00e9 \u65e5\u672c \U0001f600",
                "q": '"quote" \\ back\nline\ttab',
                "ctl": "\x01\x1f\x7f",
            },
        },
        OPEN
        + '{"url":"/x","props":{"s":"\\u003c!-- a \\u003e b \\u0026\\u0026 c --\\u003e",'
        + '"u":"\\u2028\\u2029","e":"caf\u00e9 \u65e5\u672c \U0001f600",'
        + '"q":"\\"quote\\" \\\\ back\\nline\\ttab","ctl":"\\u0001\\u001f\x7f"}}'
        + CLOSE,
        id="unsafe and non-ASCII characters",
    ),
    pytest.param(
        {
            "url": "/n",
            "props": {
                "n": [0, -1, 42, 1234567890],
                "b": [True, False],
                "z": None,
                "nested": {"a": [{"b": {"c": []}}], "d": {}},
            },
        },
        OPEN
        + '{"url":"/n","props":{"n":[0,-1,42,1234567890],"b":[true,false],"z":null,'
        + '"nested":{"a":[{"b":{"c":[]}}],"d":{}}}}'
        + CLOSE,
        id="integers, booleans, null and nested values",
    ),
    pytest.param(
        {"url": "/s", "props": {"lone": "a\ud800b\udfff", "pair": "\U0001f600"}},
        OPEN + '{"url":"/s","props":{"lone":"a\\ud800b\\udfff","pair":"\U0001f600"}}' + CLOSE,
        id="lone surrogates",
    ),
]


@pytest.mark.parametrize(("state", "expected"), FIXTURES)
def test_the_tag_is_byte_identical_to_state_script_of_the_ssr_package(state, expected):
    assert state_script(state).encode("utf-8") == expected.encode("utf-8")


def test_the_tag_is_safe_for_a_template():
    assert isinstance(state_script({"url": "/", "props": {}}), SafeString)


def test_the_id_is_the_id_that_the_ember_service_reads():
    assert STATE_ID == "veneer-state"


def test_django_types_use_the_django_json_encoder():
    state = {
        "url": "/",
        "props": {
            "at": datetime.datetime(2026, 12, 5, 9, 30, tzinfo=datetime.timezone.utc),
            "price": decimal.Decimal("9.50"),
            "id": uuid.UUID("12345678-1234-5678-1234-567812345678"),
        },
    }
    assert state_script(state) == (
        OPEN + '{"url":"/","props":{"at":"2026-12-05T09:30:00Z","price":"9.50",'
        '"id":"12345678-1234-5678-1234-567812345678"}}' + CLOSE
    )


def test_a_value_that_is_not_json_is_an_error():
    with pytest.raises(ValueError):
        state_script({"url": "/", "props": {"x": float("nan")}})
