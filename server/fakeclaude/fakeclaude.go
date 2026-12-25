// Package fakeclaude does what a Claude session does with the plugin: it starts its server, runs its hooks and calls
// its tools.
package fakeclaude

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

const ourTools = "mcp__plugin_ai-node-factory_factory__"

type Claude struct {
	Session string
	program string
	env     []string
	link    *mcp.ClientSession
}

// Said is what a hook answers.
type Said struct {
	Decision string
	Reason   string
	Specific struct {
		Decision     string         `json:"permissionDecision"`
		Reason       string         `json:"permissionDecisionReason"`
		UpdatedInput map[string]any `json:"updatedInput"`
	} `json:"hookSpecificOutput"`
}

// Open starts a session with the server of the plugin, whose files live in home.
func Open(ctx context.Context, program, home string) (*Claude, error) {
	c := &Claude{Session: rand.Text(), program: program, env: append(os.Environ(), "AI_NODE_FACTORY_HOME="+home)}
	server := exec.Command(program)
	server.Env = c.env
	client := mcp.NewClient(&mcp.Implementation{Name: "fake-claude", Version: "0.0.0"}, nil)
	link, err := client.Connect(ctx, &mcp.CommandTransport{Command: server}, nil)
	c.link = link
	return c, err
}

func (c *Claude) Close() error { return c.link.Close() }

// Hook runs the real hook of the plugin.
func (c *Claude) Hook(event string, more map[string]any) (Said, error) {
	input := map[string]any{"hook_event_name": event, "session_id": c.Session, "cwd": "/project"}
	for key, value := range more {
		input[key] = value
	}
	var said Said
	body, err := json.Marshal(input)
	if err != nil {
		return said, err
	}
	hook := exec.Command(c.program, "hook")
	hook.Env, hook.Stdin = c.env, bytes.NewReader(body)
	out, err := hook.Output()
	if err != nil || len(out) == 0 {
		return said, err
	}
	return said, json.Unmarshal(out, &said)
}

// Try says why an action is refused, or nothing when it goes through. agent is empty for the main session.
func (c *Claude) Try(tool string, input map[string]any, agent string) (refused string, err error) {
	said, err := c.Hook("PreToolUse", map[string]any{"tool_name": tool, "tool_input": input, "agent_id": agent})
	if said.Specific.Decision == "deny" {
		return said.Specific.Reason, err
	}
	return "", err
}

// Call uses a tool of the plugin and gives the text it answers.
func (c *Claude) Call(ctx context.Context, tool string, input map[string]any, agent string) (string, error) {
	said, err := c.Hook(
		"PreToolUse",
		map[string]any{"tool_name": ourTools + tool, "tool_input": input, "agent_id": agent},
	)
	if err != nil {
		return "", err
	}
	result, err := c.link.CallTool(ctx, &mcp.CallToolParams{Name: tool, Arguments: said.Specific.UpdatedInput})
	if err != nil {
		return "", err
	}
	text, ok := result.Content[0].(*mcp.TextContent)
	if !ok || result.IsError {
		return "", fmt.Errorf("%s failed: %+v", tool, result.Content[0])
	}
	return text.Text, nil
}
