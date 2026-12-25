// One program for the whole plugin: the MCP server of the session, which also serves the page, and its hooks.
package main

import (
	"fmt"
	"os"
	"path/filepath"
)

func main() {
	home, err := homeDir()
	if err == nil {
		if len(os.Args) > 1 && os.Args[1] == "hook" {
			err = runHook(home, os.Stdin, os.Stdout)
		} else {
			err = serveTrial(home)
		}
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func homeDir() (string, error) {
	if home := os.Getenv("AI_NODE_FACTORY_HOME"); home != "" {
		return home, nil
	}
	user, err := os.UserHomeDir()
	return filepath.Join(user, ".ai-node-factory"), err
}
