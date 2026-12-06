"""The template tag library `veneer`. Load it in a template with `{% load veneer %}`.

- `{% veneer_island "PostCard" props %}` writes the markup of one island.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from django import template
from django.utils.safestring import SafeString

from ..shortcuts import island

register = template.Library()


@register.simple_tag(takes_context=True)
def veneer_island(
    context: template.Context, name: str, props: Mapping[str, Any] | None = None
) -> SafeString:
    """Writes the markup of one island: `veneer_django.island(request, name, props)`.

    The tag takes the request from the context. A template that a view renders with a request,
    for example with `django.shortcuts.render(request, ...)`, has it. It is
    `RequestContext.request`, or the variable `request` of the context processor
    `django.template.context_processors.request`.
    """
    request = getattr(context, "request", None) or context.get("request")
    if request is None:
        raise ValueError(
            "{% veneer_island %} needs the request in the context. Render the template with "
            "the request, for example with django.shortcuts.render(request, ...)."
        )
    return island(request, name, props)
