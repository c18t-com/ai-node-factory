#!/bin/sh
# Builds the program for each system into the plugin, or only for this machine with --here.
set -e
cd "$(dirname "$0")/../server"
version=$(sed -n 's/.*"version": "\(.*\)".*/\1/p' ../plugin/.claude-plugin/plugin.json)
build() {
  extension=-$1-$2
  [ "$1" = windows ] && extension=.exe
  CGO_ENABLED=0 GOOS=$1 GOARCH=$2 go build -trimpath -ldflags="-s -w -X main.version=$version" -o "../plugin/server/factory$extension" .
}
# What the module of the plugin declares to Claude Code.
go run . tools > ../plugin/hooks/tools.js
if [ "$1" = --here ]; then
  build "$(go env GOOS)" "$(go env GOARCH)"
  exit
fi
for target in darwin-arm64 darwin-amd64 linux-arm64 linux-amd64 windows-amd64; do
  build "${target%-*}" "${target#*-}"
done
