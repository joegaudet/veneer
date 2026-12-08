"""Writes the manifest of the server functions.

    python -m veneer.functions blog.functions:functions --out frontend/server-functions.json

The target is `<module>[:<attribute>]`. The default attribute is `functions`. With no `--out`,
the manifest goes to stdout.
"""

from __future__ import annotations

import argparse
import importlib
import sys
from pathlib import Path


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m veneer.functions", description=__doc__)
    parser.add_argument("target", help="<module>[:<attribute>], for example blog.functions")
    parser.add_argument("--out", help="the manifest file to write")
    options = parser.parse_args(argv)
    module, _, attribute = options.target.partition(":")
    text = getattr(importlib.import_module(module), attribute or "functions").manifest_json()
    if options.out:
        Path(options.out).write_text(text, encoding="utf-8", newline="\n")
    else:
        sys.stdout.write(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
