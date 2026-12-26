package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// declareTools writes the tools as the module of the plugin declares them to Claude Code, before any server runs.
func declareTools(out io.Writer) error {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	here, there := mcp.NewInMemoryTransports()
	if _, err := (&app{}).tools().Connect(ctx, here, nil); err != nil {
		return err
	}
	client, err := mcp.NewClient(&mcp.Implementation{Name: "build"}, nil).Connect(ctx, there, nil)
	if err != nil {
		return err
	}
	list, err := client.ListTools(ctx, nil)
	if err != nil {
		return err
	}
	type tool struct {
		Name        string         `json:"name"`
		Description string         `json:"description"`
		InputSchema map[string]any `json:"inputSchema"`
	}
	var all []tool
	for _, t := range list.Tools {
		schema, ok := t.InputSchema.(map[string]any)
		if !ok {
			return fmt.Errorf("the tool %s has no schema", t.Name)
		}
		// The module fills them: Claude has nothing to say about them.
		if properties, ok := schema["properties"].(map[string]any); ok {
			for _, name := range []string{"session", "agent", "folder"} {
				delete(properties, name)
			}
		}
		all = append(all, tool{t.Name, t.Description, schema})
	}
	declared, err := json.MarshalIndent(all, "", "  ")
	if err != nil {
		return err
	}
	_, err = fmt.Fprintf(
		out,
		"// Written by scripts/build.sh from the tools of the server.\nexport default %s\n",
		declared,
	)
	return err
}
