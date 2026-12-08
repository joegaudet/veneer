"""`manage.py veneer_functions --out <file>`: writes the manifest of the server functions."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from django.core.management.base import BaseCommand

from ...functions import registry


class Command(BaseCommand):
    help = "Writes the manifest of the server functions (stdout with no --out)."

    def add_arguments(self, parser: Any) -> None:
        parser.add_argument("--out", help="the manifest file to write")

    def handle(self, *args: Any, out: str | None = None, **options: Any) -> None:
        text = registry.manifest_json()
        if out:
            Path(out).write_text(text, encoding="utf-8", newline="\n")
        else:
            self.stdout.write(text, ending="")
