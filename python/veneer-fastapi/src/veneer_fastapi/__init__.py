"""The FastAPI adapter of Veneer. It uses the core package `veneer` and its async client."""

from veneer import Config, RenderError, Unavailable, UnsafeRedirect, VeneerError

from .markup import island_markup, state_script
from .responses import island, render
from .templating import install, veneer_island

__all__ = [
    "Config",
    "RenderError",
    "Unavailable",
    "UnsafeRedirect",
    "VeneerError",
    "install",
    "island",
    "island_markup",
    "render",
    "state_script",
    "veneer_island",
]
