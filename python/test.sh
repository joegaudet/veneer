#!/bin/sh
# Tests the Python packages of Veneer: the core package (veneer-core, import name `veneer`),
# veneer-django and veneer-fastapi. Each package has its own venv (.venv in its folder), so each
# package gets only the dependencies that it declares. The script makes the venvs and installs
# the packages (editable, with the test extra), so it works on a clean checkout. It needs python3
# (3.10 or later) on the PATH.
#
#   sh python/test.sh       the unit tests, `ruff check` and `ruff format --check`
#   sh python/test.sh e2e   the e2e tests: the real render sidecar (Node 24 and `pnpm build`)
set -eu
cd "$(dirname "$0")"

case "${1:-unit}" in
  unit) mode=unit ;;
  e2e) mode=e2e ;;
  *)
    echo "usage: sh python/test.sh [e2e]" >&2
    exit 2
    ;;
esac

# run DIR PIP_ARGS...: makes the venv of DIR, installs PIP_ARGS, and runs the checks of the mode.
run() {
  dir=$1
  shift
  echo "== python/$dir ($mode)"
  (
    cd "$dir"
    python3 -m venv .venv
    .venv/bin/pip install --quiet "$@"
    if [ "$mode" = e2e ]; then
      .venv/bin/python -m pytest -m e2e
    else
      .venv/bin/python -m pytest
      .venv/bin/ruff check src tests
      .venv/bin/ruff format --check src tests
    fi
  )
}

run veneer-core -e '.[test]'
run veneer-django -e ../veneer-core -e '.[test]'
run veneer-fastapi -e '../veneer-core[async]' -e '.[test]'
