"""The errors of Veneer."""

from __future__ import annotations


class VeneerError(Exception):
    """An error of Veneer. `status` is the HTTP status of the sidecar, or None."""

    def __init__(self, message: str, status: int | None = None) -> None:
        super().__init__(message)
        self.status = status


class Unavailable(VeneerError):
    """The sidecar cannot render the page now: the connection failed, the time limit passed,
    the sidecar answered 5xx, or the answer is not a render result. With the fallback, the page
    renders in the browser.
    """


class RenderError(VeneerError):
    """The sidecar refused the render request (4xx), for example because the URL is not a path
    on this site. The message is the message of the sidecar. This is an error of the host, so
    there is no fallback.
    """


class UnsafeRedirect(VeneerError):
    """The app sent a redirect to a location that is not a path on this site. A browser can read
    `//host` or `/\\host` as a URL of a different host, so the adapter does not send it.
    """
