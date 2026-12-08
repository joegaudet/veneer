"""The default template `veneer/page.html` gives the bytes of `veneer.document()` of the core
package with `root_id="veneer-root"`: the bytes of `pageHtml()` of `@veneer-ts/ssr`, for a page
with head HTML. (With no head HTML, the template has a line with only spaces in the `<head>`, and
`document()` has no line.) The Rails gem has the same test for its layout
(ruby/veneer-rails/test/veneer/layout_test.rb).
"""

import pytest
import veneer

import veneer_django


@pytest.fixture
def veneer_settings(settings, sidecar):
    settings.VENEER = {"SIDECAR_URL": sidecar.url, "TIMEOUT": 1}
    return settings.VENEER


def test_the_default_template_is_the_document_of_the_core(veneer_settings, sidecar, rf, csrf_token):
    result = sidecar.answer_result()
    response = veneer_django.render(rf.get("/posts/1"))
    state = {**result["state"], "csrf": csrf_token, "csrfField": "csrfmiddlewaretoken"}
    page = veneer.Page(200, result["head"], result["body"], state)
    assert response.content.decode("utf-8") == veneer.document(page, root_id="veneer-root")
