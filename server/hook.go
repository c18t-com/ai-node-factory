package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

const ourTools = "mcp__ai-node-factory__"

// wakeUp begins the messages that the module of the plugin submits: see plugin/hooks/register.js.
const wakeUp = "(From AI Node Factory)"

var readingTools = []string{"Read", "Glob", "Grep", "LSP", "ToolSearch"}

type hookInput struct {
	Event     string         `json:"hook_event_name"`
	Source    string         `json:"source"`
	SessionID string         `json:"session_id"`
	Folder    string         `json:"cwd"`
	AgentID   string         `json:"agent_id"`
	Tool      string         `json:"tool_name"`
	ToolInput map[string]any `json:"tool_input"`
	ToolUseID string         `json:"tool_use_id"`
	Prompt    string         `json:"prompt"`

	ToolResponse json.RawMessage `json:"tool_response"`
}

type hookAnswer struct {
	Decision string          `json:"decision,omitempty"`
	Reason   string          `json:"reason,omitempty"`
	Specific *specificAnswer `json:"hookSpecificOutput,omitempty"`
}

type specificAnswer struct {
	Event    string `json:"hookEventName"`
	Decision string `json:"permissionDecision,omitempty"`
	Context  string `json:"additionalContext,omitempty"`
	Reason   string `json:"permissionDecisionReason,omitempty"`
}

// marker is there while the session follows a run: it says where its server is.
type marker struct {
	Address string `json:"address"`
	Secret  string `json:"secret"`
}

func markerPath(home, session string) string {
	return filepath.Join(home, "sessions", filepath.Base(session)+".json")
}

// runHook must stay light: it runs at each action of Claude, and without a run it only reads one file.
func runHook(home string, in io.Reader, out io.Writer) error {
	body, err := io.ReadAll(in)
	if err != nil {
		return err
	}
	var hook hookInput
	if err := json.Unmarshal(body, &hook); err != nil {
		return err
	}
	path := markerPath(home, hook.SessionID)
	switch {
	case hook.Event == "SessionStart":
		// Left behind by a session that was killed, then resumed.
		if hook.Source != "compact" {
			_ = os.Remove(path)
		}
		return nil
	case hook.Event == "PreToolUse" && strings.HasPrefix(hook.Tool, ourTools):
		return json.NewEncoder(out).Encode(hookAnswer{Specific: &specificAnswer{
			Event: hook.Event, Decision: "allow",
		}})
	case hook.Event == "PreToolUse" && slices.Contains(readingTools, hook.Tool):
		return nil
	}
	answer, err := askServer(path, body)
	if dial, ok := errors.AsType[*net.OpError](err); ok && dial.Op == "dial" && hook.Event != "PreToolUse" {
		// The server has stopped, and its run with it. The developer who writes takes over from there.
		if hook.Event == "UserPromptSubmit" {
			return os.Remove(path)
		}
		return nil
	}
	if err != nil && hook.Event == "PreToolUse" {
		return json.NewEncoder(out).Encode(hookAnswer{Specific: &specificAnswer{
			Event:    hook.Event,
			Decision: "deny",
			Reason: "AI Node Factory does not answer: its run is paused and nothing can be changed. Do nothing more and " +
				"end your turn. The developer starts it again with /ai-node-factory:start.",
		}})
	}
	if err != nil {
		return err
	}
	_, err = out.Write(answer)
	return err
}

func askServer(path string, body []byte) ([]byte, error) {
	saved, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var at marker
	if err := json.Unmarshal(saved, &at); err != nil {
		return nil, err
	}
	req, err := http.NewRequest(http.MethodPost, "http://"+at.Address+"/hook", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+at.Secret)
	client := http.Client{Timeout: 5 * time.Second}
	res, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("server answered %s", res.Status)
	}
	return io.ReadAll(res.Body)
}
