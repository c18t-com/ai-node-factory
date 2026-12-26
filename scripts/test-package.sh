#!/bin/sh
# Tests ai-node-factory.zip as Claude Code installs it: unpacked elsewhere, and started the way the plugin says.
set -e
cd "$(dirname "$0")/.."
folder=$(mktemp -d)
trap 'rm -rf "$folder"' EXIT
unzip -q ai-node-factory.zip -d "$folder"
for file in .claude-plugin/plugin.json hooks/hooks.json hooks/register.js hooks/tools.js skills/start/SKILL.md LICENSE \
  server/factory server/factory-darwin-arm64 server/factory-darwin-amd64 \
  server/factory-linux-arm64 server/factory-linux-amd64 server/factory.exe; do
  [ -s "$folder/$file" ] || { echo "$file is missing from the zip" >&2; exit 1; }
done
# Claude Code would start its servers with every session, even those that never use the plugin.
if [ -e "$folder/.mcp.json" ] || grep -q mcpServers "$folder/.claude-plugin/plugin.json"; then
  echo "the server must only start with the skill" >&2
  exit 1
fi
cd server
FACTORY_PROGRAM="$folder/server/factory" go test -count 1 .
