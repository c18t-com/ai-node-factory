#!/bin/sh
# PreToolUse: blocks Claude's file edits while this repository is on main.
file=$(jq -r '.tool_input.file_path // .tool_input.notebook_path // empty')
[ -n "$file" ] || exit 0

# Resolve from the file, not the project: it may live in a worktree or another repository.
dir=$(dirname "$file")
while [ ! -d "$dir" ]; do dir=$(dirname "$dir"); done
common_dir() { git -C "$1" rev-parse --path-format=absolute --git-common-dir 2>/dev/null; }
[ "$(common_dir "$dir")" = "$(common_dir "$CLAUDE_PROJECT_DIR")" ] || exit 0
[ "$(git -C "$dir" branch --show-current)" = main ] || exit 0

echo "Refusé : on est sur main. Créer une branche avant de modifier : git switch -c <type>/<slug>" >&2
exit 2
