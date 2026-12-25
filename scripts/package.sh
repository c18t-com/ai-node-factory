#!/bin/sh
# Makes ai-node-factory.zip, what Claude Code installs, from the plugin already built for each system.
set -e
cd "$(dirname "$0")/.."
folder=$(mktemp -d)
trap 'rm -rf "$folder"' EXIT
cp -R plugin/. LICENSE "$folder"
sed "s/\"version\": \"0.0.0\"/\"version\": \"${VERSION:?}\"/" plugin/.claude-plugin/plugin.json > "$folder/.claude-plugin/plugin.json"
rm -f ai-node-factory.zip
(cd "$folder" && zip -qr - .) > ai-node-factory.zip
