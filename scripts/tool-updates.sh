#!/bin/bash
# Lists the newer versions of the tools in mise.toml, out for a week at least: <tool> <version> <same | major>.
set -euo pipefail
cd "$(dirname "$0")/.."
export MISE_MINIMUM_RELEASE_AGE=7d

sed -n '/^\[tools\]/,/^$/s/^"\{0,1\}\([^"= ]*\)"\{0,1\} = "\(.*\)"$/\1 \2/p' mise.toml | while read -r tool now; do
  same=$(mise latest "$tool@${now%%.*}" </dev/null)
  last=$(mise latest "$tool" </dev/null)
  # The week may leave out the version in use: never go back.
  newer() { [ -n "$1" ] && [ "$1" != "$now" ] && [ "$(printf '%s\n' "$now" "$1" | sort -V | tail -1)" = "$1" ]; }
  if newer "$same"; then echo "$tool $same same"; fi
  if [ "${last%%.*}" != "${now%%.*}" ] && newer "$last"; then echo "$tool $last major"; fi
done
