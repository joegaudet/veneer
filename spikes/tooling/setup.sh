#!/usr/bin/env bash
# Install the tooling spike: its npm packages, the upstream clones and the downloads.
# Run it from any folder. Build packages/compiler first (pnpm build at the root).
# With --all, it also clones the repos that the report cites for line numbers only.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cd "$here"

clone() { # name url commit
  if [ -d "upstream/$1/.git" ]; then return; fi
  git clone --quiet --filter=blob:none "$2" "upstream/$1"
  git -C "upstream/$1" checkout --quiet "$3"
}

mkdir -p upstream dl
clone vsc-ember-syntax https://github.com/lifeart/vsc-ember-syntax 715c2d7043b19c330fb620f6c14a619d72a9eb35
clone tree-sitter-glimmer https://github.com/ember-tooling/tree-sitter-glimmer c67a73679db2945a686ca45d3e5318d86138e72a

if [ "${1:-}" = "--all" ]; then
  clone glint https://github.com/typed-ember/glint f0c977afe1517be7a9cf166d967de2d706c7f543
  clone ember-template-lint https://github.com/ember-template-lint/ember-template-lint cf8046e3b575503b7e62f4b64a9fb7f32daabecb
  clone eslint-plugin-ember https://github.com/ember-cli/eslint-plugin-ember f4cb448b3d3aa4eeddc9089dc59a3a55e21b0a04
  clone ember-eslint-parser https://github.com/ember-tooling/ember-eslint-parser 36862c51e6a0d47cbb5c8eba857459bc1306fdc3
  clone ember-estree https://github.com/NullVoxPopuli/ember-estree b78ca65851fe13d2df249ed058f3a7671a10e4d2
  clone ember-language-server https://github.com/ember-tooling/ember-language-server f38b2b63b00f6fac7055d347445a4791a85c0184
  clone prettier-plugin-ember-template-tag https://github.com/ember-tooling/prettier-plugin-ember-template-tag ef2932e6e7f234f669206bb5cd7c1e4cf87f2a73
  clone tree-sitter-glimmer-javascript https://github.com/NullVoxPopuli/tree-sitter-glimmer-javascript d9cf7a2f1dad3c6b660148eaf77e955d418fdb8b
  clone tree-sitter-glimmer-typescript https://github.com/NullVoxPopuli/tree-sitter-glimmer-typescript 12d98944c1d5077b957cbdb90d663a7c4d50118c
  clone vscode-ember https://github.com/ember-tooling/vscode-ember f7e4c4290831893b4c17adfb68127adc2e44337e
fi

# The TextMate grammars of TypeScript, JavaScript, HTML and CSS.
if [ ! -d dl/tmg/package ]; then
  mkdir -p dl/tmg
  (cd dl/tmg && npm pack --silent tm-grammars@1.32.22 >/dev/null && tar xzf tm-grammars-1.32.22.tgz)
fi

npm ci --silent
(cd editors && npm ci --silent)
(cd editors/ts-probe && npm ci --silent)
echo "Tooling spike: ready."
