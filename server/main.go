// One program for the whole plugin: the MCP server of the session, which also serves the page, and its hooks.
package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// version is set by the build of a release.
var version = "0.0.0"

func main() {
	if err := start(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func start() error {
	home, err := homeDir()
	if err != nil {
		return err
	}
	if len(os.Args) > 1 && os.Args[1] == "hook" {
		return runHook(home, os.Stdin, os.Stdout)
	}
	a, err := newApp(home, openBrowser)
	if err != nil {
		return err
	}
	// It ends with the session, which closes its input.
	return errors.Join(a.tools().Run(context.Background(), &mcp.StdioTransport{}), a.close())
}

func homeDir() (string, error) {
	if home := os.Getenv("AI_NODE_FACTORY_HOME"); home != "" {
		return home, nil
	}
	user, err := os.UserHomeDir()
	return filepath.Join(user, ".ai-node-factory"), err
}
