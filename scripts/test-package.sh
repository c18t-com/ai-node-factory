#!/bin/sh
# Tests ai-node-factory.zip as Claude Code installs it: unpacked elsewhere, and started the way the plugin says.
set -e
cd "$(dirname "$0")/.."
folder=$(mktemp -d)
trap 'rm -rf "$folder"' EXIT
unzip -q ai-node-factory.zip -d "$folder"
for file in .claude-plugin/plugin.json .mcp.json hooks/hooks.json skills/start/SKILL.md LICENSE \
  server/factory server/factory-darwin-arm64 server/factory-darwin-amd64 \
  server/factory-linux-arm64 server/factory-linux-amd64 server/factory.exe; do
  [ -s "$folder/$file" ] || { echo "$file is missing from the zip" >&2; exit 1; }
done
cd server
FACTORY_PROGRAM="$folder/server/factory" go test -count 1 .
