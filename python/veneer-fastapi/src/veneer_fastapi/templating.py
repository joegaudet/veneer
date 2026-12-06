"""The Jinja global `veneer_island` for the templates of FastAPI (`Jinja2Templates`).

```python
templates = Jinja2Templates(directory="templates")
veneer_fastapi.install(templates)
```

```jinja
<main>{{ veneer_island("PostCard", props) }}</main>
```

Starlette adds its global `url_for` in the same way: a function with `pass_context` that reads
`request` from the context of the template
(https://github.com/encode/starlette/blob/master/starlette/templating.py, `_setup_env_defaults`).
"""

from __future__ import annotations

from collections.abc import Coroutine
from typing import Any

import jinja2
from fastapi.templating import Jinja2Templates
from markupsafe import Markup

from .responses import island, island_sync


@jinja2.pass_context
def veneer_island(
    context: jinja2.runtime.Context, name: str, props: Any = None
) -> Markup | Coroutine[Any, Any, Markup]:
    """Writes the markup of one island: `veneer_fastapi.island(request, name, props)`.

    The global takes the request from the context. `TemplateResponse(request, ...)` puts it
    there. In an environment with `enable_async=True`, the global uses the async client, and
    Jinja awaits it (`render_async()`). In other environments, it uses the sync client: it
    blocks until the sidecar answers.
    """
    request = context.get("request")
    if request is None:
        raise ValueError(
            "veneer_island() needs the request in the context. Render the template with "
            "the request, for example with templates.TemplateResponse(request, ...)."
        )
    if context.environment.is_async:
        return island(request, name, props)
    return island_sync(request, name, props)


def install(templates: Jinja2Templates | jinja2.Environment) -> None:
    """Adds the global `veneer_island` to the Jinja environment of `templates`."""
    env = templates.env if isinstance(templates, Jinja2Templates) else templates
    env.globals["veneer_island"] = veneer_island
