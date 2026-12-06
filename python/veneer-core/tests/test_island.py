"""The island markup must be byte-identical to `islandMarkup()` of `@veneer-ts/ssr`.

Each expected string comes from the built package. To make them again, run Node 24 in the root
of the monorepo after `pnpm build`:

    node -e "import('./packages/ssr/dist/index.js').then(m => console.log(JSON.stringify(
      m.islandMarkup({ name: 'PostCard', props: {}, body: '' }))))"

Use the same name, props and body as in the fixture below. JSON.stringify of the output shows each
control character as an escape. The fixtures use only strings, integers, booleans, null, arrays
and objects with no integer-like keys: for these values, JavaScript and Python write the same JSON.
The Rails gem has the same cases (ruby/veneer-rails/test/support/island_markup_cases.rb), and
the Django package too (python/veneer-django/tests/test_island.py).
"""

import datetime
import json
import types

import pytest

from veneer import ISLAND_NAME, island_markup, state_script

FIXTURES = [
    pytest.param(
        "PostCard",
        {"post": {"title": "Hello", "tags": ["a", "b"]}},
        "<article><h1>Hello</h1></article>",
        '<div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>'
        '{"post":{"title":"Hello","tags":["a","b"]}}</script>'
        "<div data-veneer-root><article><h1>Hello</h1></article></div></div>",
        id="a post card",
    ),
    pytest.param(
        "PostCard",
        {},
        "",
        '<div data-veneer-island="PostCard"><script type="application/json" data-veneer-props>'
        "{}</script><div data-veneer-root></div></div>",
        id="an empty body and no props",
    ),
    pytest.param(
        "Comment",
        {"html": "</script><!-- <b>&amp;</b> -->", "lines": "a\u2028b\u2029c"},
        "",
        '<div data-veneer-island="Comment"><script type="application/json" data-veneer-props>'
        '{"html":"\\u003c/script\\u003e\\u003c!-- \\u003cb\\u003e\\u0026amp;\\u003c/b\\u003e'
        ' --\\u003e","lines":"a\\u2028b\\u2029c"}</script>'
        "<div data-veneer-root></div></div>",
        id="props that try to close the script tag",
    ),
    pytest.param(
        "Card",
        {
            "quote": '"q"',
            "backslash": "a\\b",
            "slash": "a/b",
            "controls": "\x00\x01\b\t\n\x0b\x0c\r\x1f",
            "delete": "\x7f",
            "accents": "caf\u00e9",
            "cjk": "\u65e5\u672c\u8a9e",
            "emoji": "\U0001f600",
        },
        "<p>caf\u00e9 \u65e5\u672c\u8a9e \U0001f600</p>",
        '<div data-veneer-island="Card"><script type="application/json" data-veneer-props>'
        '{"quote":"\\"q\\"","backslash":"a\\\\b","slash":"a/b",'
        '"controls":"\\u0000\\u0001\\b\\t\\n\\u000b\\f\\r\\u001f","delete":"\x7f",'
        '"accents":"caf\u00e9","cjk":"\u65e5\u672c\u8a9e","emoji":"\U0001f600"}</script>'
        "<div data-veneer-root><p>caf\u00e9 \u65e5\u672c\u8a9e \U0001f600</p></div></div>",
        id="escapes and Unicode",
    ),
    pytest.param(
        "Table",
        {
            "string": "text",
            "zero": 0,
            "negative": -42,
            "large": 9007199254740991,
            "yes": True,
            "no": False,
            "none": None,
            "list": [1, "two", [3], {"four": 4}],
            "empty_list": [],
            "empty_object": {},
            "nested": {"a": {"b": {"c": "d"}}},
        },
        "<table></table>",
        '<div data-veneer-island="Table"><script type="application/json" data-veneer-props>'
        '{"string":"text","zero":0,"negative":-42,"large":9007199254740991,"yes":true,'
        '"no":false,"none":null,"list":[1,"two",[3],{"four":4}],"empty_list":[],'
        '"empty_object":{},"nested":{"a":{"b":{"c":"d"}}}}</script>'
        "<div data-veneer-root><table></table></div></div>",
        id="nested props and each JSON type",
    ),
    pytest.param(
        "x9.Y_z-w",
        {"n": 1},
        "<span>1</span>",
        '<div data-veneer-island="x9.Y_z-w"><script type="application/json" data-veneer-props>'
        '{"n":1}</script><div data-veneer-root><span>1</span></div></div>',
        id="a name with each kind of character",
    ),
    pytest.param(
        "Note",
        {"text": "a & b"},
        '<p class="note">a &amp; b</p><!-- end -->',
        '<div data-veneer-island="Note"><script type="application/json" data-veneer-props>'
        '{"text":"a \\u0026 b"}</script>'
        '<div data-veneer-root><p class="note">a &amp; b</p><!-- end --></div></div>',
        id="the body is HTML, as it is",
    ),
]


@pytest.mark.parametrize(("name", "props", "body", "expected"), FIXTURES)
def test_the_markup_is_byte_identical_to_island_markup_of_the_ssr_package(
    name, props, body, expected
):
    assert island_markup(name, props, body).encode("utf-8") == expected.encode("utf-8")


def test_the_markup_is_a_str():
    assert type(island_markup("PostCard", {}, "")) is str


def test_the_props_have_the_escapes_of_the_state_script():
    props = {"a": "</script>& \u2028 \u2029", "lone": "a\ud800b"}
    state = str(state_script({"props": props}))
    markup = str(island_markup("Card", props, ""))
    state_props = state[state.index('{"props":') + len('{"props":') : state.rindex("}</script>")]
    markup_props = markup[markup.index("data-veneer-props>") + 18 : markup.index("</script>")]
    assert markup_props == state_props


class DateEncoder(json.JSONEncoder):
    def default(self, o):
        if isinstance(o, datetime.date):
            return o.isoformat()
        return super().default(o)


def test_the_encoder_argument_writes_other_types():
    props = {"at": datetime.date(2026, 12, 5)}
    markup = island_markup("Card", props, "", encoder=DateEncoder)
    assert 'data-veneer-props>{"at":"2026-12-05"}</script>' in markup


def test_a_type_that_json_does_not_know_is_an_error():
    with pytest.raises(TypeError):
        island_markup("Card", {"at": datetime.date(2026, 12, 5)}, "")


def test_props_can_be_a_mapping_that_is_not_a_dict():
    assert island_markup("Card", types.MappingProxyType({"a": 1}), "") == island_markup(
        "Card", {"a": 1}, ""
    )


@pytest.mark.parametrize(
    "name",
    [
        "",
        "1Card",
        "-Card",
        ".Card",
        "_Card",
        "Post Card",
        'Post"Card',
        "Post'Card",
        "<script>",
        "Post/Card",
        "Post>Card",
        "P\u00f6stCard",
        "PostCard\n",
        "\nPostCard",
        "Post\nCard",
        "Post\x00",
        "\uff30ostCard",
    ],
)
def test_an_invalid_name_is_an_error(name):
    with pytest.raises(ValueError, match=r"\[A-Za-z\]\[A-Za-z0-9_\.-\]\*") as raised:
        island_markup(name, {}, "")
    assert repr(name) in str(raised.value)


@pytest.mark.parametrize("name", [None, 42, ["PostCard"], b"PostCard"])
def test_a_name_that_is_not_a_str_is_an_error(name):
    with pytest.raises(ValueError):
        island_markup(name, {}, "")


@pytest.mark.parametrize(
    "name", ["A", "z", "PostCard", "post-card", "post_card", "blog.PostCard", "a.b-c_d9"]
)
def test_valid_names(name):
    assert ISLAND_NAME.fullmatch(name)
    assert f'data-veneer-island="{name}"' in island_markup(name, {}, "")


@pytest.mark.parametrize("props", [[1, 2], "props", 1, None, True])
def test_props_that_are_not_a_mapping_are_an_error(props):
    with pytest.raises(TypeError, match="the props of an island must be a mapping"):
        island_markup("Card", props, "")


def test_a_body_that_is_not_a_str_is_an_error():
    with pytest.raises(TypeError, match="the body of an island must be a str"):
        island_markup("Card", {}, None)


def test_a_value_that_is_not_json_is_an_error():
    with pytest.raises(ValueError):
        island_markup("Card", {"x": float("nan")}, "")
