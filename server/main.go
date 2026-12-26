// One program for the whole plugin: the MCP server of the session, which also serves the page, and its hooks.
package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// version is set by scripts/build.sh.
var version = "dev"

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
	if len(os.Args) > 1 && os.Args[1] == "tools" {
		return declareTools(os.Stdout)
	}
	a, err := newApp(home, openBrowser)
	if err != nil {
		return err
	}
	// It ends with the session, which closes its input or sends a signal, or when the developer stops it from a page.
	ctx, quit := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM, syscall.SIGHUP)
	defer quit()
	a.quit = quit
	// The calls that wait would hold it back.
	context.AfterFunc(ctx, a.stop)
	err = a.tools().Run(ctx, &mcp.StdioTransport{})
	if ctx.Err() != nil {
		err = nil
	}
	return errors.Join(err, a.close())
}

func homeDir() (string, error) {
	if home := os.Getenv("AI_NODE_FACTORY_HOME"); home != "" {
		return home, nil
	}
	user, err := os.UserHomeDir()
	return filepath.Join(user, ".ai-node-factory"), err
}
