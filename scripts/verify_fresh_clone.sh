#!/usr/bin/env bash
# Does what a judge does: clone, install, test, `pnpm demo` twice, `pnpm attack`.
#
# Runs in a temporary folder with an empty home and an empty package store, so
# nothing on this machine can help. Stops at the first failure. The times go to
# evidence/fresh-clone.json.
#
#   scripts/verify_fresh_clone.sh [repository]    default: the last commit here
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
repository="${1:-$here}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir "$work/home" "$work/runs"

clean() {
  env -i PATH="$PATH" HOME="$work/home" npm_config_store_dir="$work/store" "$@"
}
timed() {
  local name="$1" from=$SECONDS
  shift
  echo "== $name"
  clean "$@"
  echo "$name $((SECONDS - from))" >>"$work/runs/seconds"
}

git clone --quiet "$repository" "$work/dialtone"
cd "$work/dialtone"
commit="$(git rev-parse HEAD)"

timed install pnpm install --frozen-lockfile
timed test pnpm test
timed typecheck pnpm typecheck
timed demo1 pnpm demo --record "$work/runs/demo1.json"
timed demo2 pnpm demo --record "$work/runs/demo2.json"
timed attack pnpm attack --record "$work/runs/attack.json"

node - "$work/runs" "$commit" "$here/evidence/fresh-clone.json" <<'SUMMARY'
const { readFileSync, writeFileSync } = require("node:fs");
const [runs, commit, out] = process.argv.slice(2);
const read = (name) => JSON.parse(readFileSync(`${runs}/${name}.json`, "utf8"));
const lines = readFileSync(`${runs}/seconds`, "utf8").trim().split("\n");
const seconds = Object.fromEntries(lines.map((line) => line.split(" ")).map(([name, s]) => [name, Number(s)]));
const summary = {
  commit,
  node: process.version,
  platform: `${process.platform} ${process.arch}`,
  seconds,
  demo: [read("demo1"), read("demo2")],
  attack: read("attack"),
};
writeFileSync(out, `${JSON.stringify(summary, null, 2)}\n`);
console.log("\nPASS", commit.slice(0, 7), seconds);
SUMMARY
