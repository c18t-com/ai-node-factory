#!/bin/sh
# Makes ai-node-factory.zip, what Claude Code installs, from the plugin already built for each system.
set -e
cd "$(dirname "$0")/.."
rm -f ai-node-factory.zip
(cd plugin && zip -qr ../ai-node-factory.zip . -x "tests/*" ".claude-plugin/types/*" tsconfig.json)
zip -q ai-node-factory.zip LICENSE
