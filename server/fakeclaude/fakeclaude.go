// Package fakeclaude does what a Claude session does with the plugin: it starts its server, runs its hooks, calls its
// tools and makes the changes that the hooks let through.
package fakeclaude

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"sync"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

const ourTools = "mcp__ai-node-factory__"

// Claude is a session that works in a folder.
type Claude struct {
	Session string
	Folder  string
	// Forbidden are the commands that the settings of Claude Code refuse, whatever the hooks say.
	Forbidden []string
	program   string
	opened    string
	env       []string
	link      *mcp.ClientSession
	server    *exec.Cmd
	// received is what the next call says it has, by agent. Calls can cross.
	received map[string][]string
	mu       sync.Mutex
}

// Said is what a hook answers.
type Said struct {
	Decision string
	Reason   string
	Specific struct {
		Decision string `json:"permissionDecision"`
		Reason   string `json:"permissionDecisionReason"`
		Context  string `json:"additionalContext"`
	} `json:"hookSpecificOutput"`
}

// Open starts a session in a folder, with the server of the plugin, whose files live in home.
func Open(ctx context.Context, program, home, folder string) (*Claude, error) {
	name, script := "browser-*", "#!/bin/sh\necho \"$1\" >> '%s'\n"
	if runtime.GOOS == "windows" {
		name, script = "browser-*.cmd", "@>>\"%s\" echo %%*\r\n"
	}
	browser, err := os.CreateTemp("", name)
	if err != nil {
		return nil, err
	}
	c := &Claude{
		Session: rand.Text(), Folder: folder, program: program, opened: browser.Name() + ".opened",
		received: map[string][]string{},
	}
	_, err = fmt.Fprintf(browser, script, c.opened)
	if err := errors.Join(err, browser.Chmod(0o700), browser.Close()); err != nil {
		return nil, err
	}
	c.env = append(os.Environ(), "AI_NODE_FACTORY_HOME="+home, "BROWSER="+browser.Name(), "CLAUDE_PROJECT_DIR="+folder)
	c.server = exec.Command(program)
	c.server.Env, c.server.Dir = c.env, folder
	client := mcp.NewClient(&mcp.Implementation{Name: "fake-claude", Version: "0.0.0"}, nil)
	c.link, err = client.Connect(ctx, &mcp.CommandTransport{Command: c.server}, nil)
	return c, err
}

// Close ends the session.
func (c *Claude) Close() error {
	_ = os.Remove(c.opened)
	_ = os.Remove(strings.TrimSuffix(c.opened, ".opened"))
	return c.link.Close()
}

// Signal reaches the server, as when the terminal is closed.
func (c *Claude) Signal(s os.Signal) error { return c.server.Process.Signal(s) }

// Opened gives the addresses that the browser was asked to open.
func (c *Claude) Opened() []string {
	content, err := os.ReadFile(c.opened)
	if err != nil {
		return nil
	}
	return strings.Fields(string(content))
}

// Hook runs the real hook of the plugin.
func (c *Claude) Hook(event string, more map[string]any) (Said, error) {
	input := map[string]any{"hook_event_name": event, "session_id": c.Session, "cwd": c.Folder}
	maps.Copy(input, more)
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

// Did is how an action went.
type Did struct {
	// Refused says why the action was not made.
	Refused string
	// Asks is true when Claude Code would ask in the terminal, as in any session.
	Asks bool
	// Context is what the hooks add for Claude.
	Context string
	Output  string
	Failed  bool
}

// Do makes an action, as Claude would: only what the hooks let through happens. agent is empty for the session itself.
func (c *Claude) Do(tool string, input map[string]any, agent string) (Did, error) {
	event := map[string]any{"tool_name": tool, "tool_input": input, "agent_id": agent, "tool_use_id": rand.Text()}
	said, err := c.Hook("PreToolUse", event)
	if err != nil {
		return Did{}, err
	}
	if said.Specific.Decision == "deny" {
		return Did{Refused: said.Specific.Reason}, nil
	}
	if command, _ := input["command"].(string); slices.Contains(c.Forbidden, command) {
		return Did{Refused: "forbidden by the settings"}, nil
	}
	did := Did{Asks: said.Specific.Decision == ""}
	switch tool {
	case "Write":
		content, _ := input["content"].(string)
		if err := os.MkdirAll(filepath.Dir(input["file_path"].(string)), 0o700); err != nil {
			return did, err
		}
		err = os.WriteFile(input["file_path"].(string), []byte(content), 0o600)
	case "Bash":
		command := exec.Command("sh", "-c", input["command"].(string))
		command.Dir = c.Folder
		output, failed := command.CombinedOutput()
		did.Output, did.Failed = string(output), failed != nil
	}
	if err != nil {
		return did, err
	}
	after := "PostToolUse"
	if did.Failed {
		after = "PostToolUseFailure"
	}
	said, err = c.Hook(after, event)
	did.Context = said.Specific.Context
	return did, err
}

var receipts = regexp.MustCompile(`\(In your next call to ai-node-factory, give received: (\[.*\])\.\)`)

// Call uses a tool of the plugin and gives the text it answers.
func (c *Claude) Call(ctx context.Context, tool string, input map[string]any, agent string) (string, error) {
	input = maps.Clone(input)
	if input == nil {
		input = map[string]any{}
	}
	c.mu.Lock()
	if len(c.received[agent]) > 0 {
		input["received"] = c.received[agent]
		delete(c.received, agent)
	}
	c.mu.Unlock()
	text, err := c.CallAsIs(ctx, tool, input, agent)
	if named := receipts.FindStringSubmatch(text); named != nil {
		var ids []string
		if err := json.Unmarshal([]byte(named[1]), &ids); err != nil {
			return "", err
		}
		c.mu.Lock()
		c.received[agent] = ids
		c.mu.Unlock()
	}
	return text, err
}

// CallAsIs is Call for a Claude that does not say what it has received.
func (c *Claude) CallAsIs(ctx context.Context, tool string, input map[string]any, agent string) (string, error) {
	said, err := c.Hook(
		"PreToolUse",
		map[string]any{"tool_name": ourTools + tool, "tool_input": input, "agent_id": agent},
	)
	if err != nil {
		return "", err
	}
	if said.Specific.Decision != "allow" {
		return "", fmt.Errorf("the hooks do not allow %s", tool)
	}
	// The module of the plugin says who calls.
	input = maps.Clone(input)
	if input == nil {
		input = map[string]any{}
	}
	input["session"], input["agent"], input["folder"] = c.Session, agent, c.Folder
	result, err := c.link.CallTool(ctx, &mcp.CallToolParams{Name: tool, Arguments: input})
	if err != nil {
		return "", err
	}
	text, ok := result.Content[0].(*mcp.TextContent)
	if !ok || result.IsError {
		return "", fmt.Errorf("%s failed: %+v", tool, result.Content[0])
	}
	return text.Text, nil
}
