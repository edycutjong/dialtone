#!/usr/bin/env bash
# Prints the next version, or nothing if there is nothing to release.
#
# It reads the commits since the last v* tag: "fix:" and "perf:" raise the last
# number, "feat:" the middle one, and "feat!:" or a "BREAKING CHANGE:" footer the
# first. Before 1.0.0 a breaking change raises the middle number instead.
# Anything else ("docs:", "ci:", "test:", ...) releases nothing.
# The first release is v0.1.0.
set -euo pipefail

last=$(git describe --tags --abbrev=0 --match 'v[0-9]*' 2>/dev/null || true)
log=$(git log --format=%B ${last:+"$last..HEAD"})
has() { grep -qE "$1" <<< "$log"; }

if has '^[a-z]+(\([^)]*\))?!: |^BREAKING CHANGE: '; then bump=major
elif has '^feat(\([^)]*\))?: '; then bump=minor
elif has '^(fix|perf)(\([^)]*\))?: '; then bump=patch
else exit 0
fi

[ -n "$last" ] || { echo v0.1.0; exit 0; }
IFS=. read -r major minor patch <<< "${last#v}"
if [ "$bump" = major ] && [ "$major" = 0 ]; then bump=minor; fi
case $bump in
  major) echo "v$((major + 1)).0.0" ;;
  minor) echo "v$major.$((minor + 1)).0" ;;
  patch) echo "v$major.$minor.$((patch + 1))" ;;
esac
