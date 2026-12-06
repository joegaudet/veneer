"""veneer-django is built on the core package `veneer` (python/veneer-core): the same errors,
the same result, the same name pattern, and the same bytes for the markup and the state script.
"""

import veneer

import veneer_django
from veneer_django import client


def test_the_errors_and_the_result_are_the_classes_of_the_core():
    assert veneer_django.VeneerError is veneer.VeneerError
    assert veneer_django.Unavailable is veneer.Unavailable
    assert veneer_django.RenderError is veneer.RenderError
    assert veneer_django.Result is veneer.Result
    assert client.Unavailable is veneer.Unavailable
    assert client.RenderError is veneer.RenderError


def test_the_island_name_and_the_state_id_are_the_values_of_the_core():
    assert veneer_django.ISLAND_NAME is veneer.ISLAND_NAME
    assert veneer_django.STATE_ID == veneer.STATE_ID


def test_the_markup_and_the_state_script_have_the_bytes_of_the_core():
    props = {"a": "</script>&  ", "n": [1, None, True]}
    assert veneer_django.island_markup("Card", props, "<p>x</p>") == veneer.island_markup(
        "Card", props, "<p>x</p>"
    )
    state = {"url": "/", "props": props}
    assert veneer_django.state_script(state) == veneer.state_script(state)


def test_the_client_of_the_settings_is_a_client_of_the_core(settings):
    settings.VENEER = {"SIDECAR_URL": "http://127.0.0.1:9000", "TIMEOUT": 0.5}
    sidecar = client.from_settings()
    assert isinstance(sidecar, veneer.Client)
    assert (sidecar.url, sidecar.timeout) == ("http://127.0.0.1:9000", 0.5)
