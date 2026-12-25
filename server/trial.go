package main

// shortcut: a fixed path of four steps, to try the link with Claude before the real engine.
// Replaced once the engine follows real workflows (task 4.1).

import (
	"context"
	"crypto/rand"
	"embed"
	"encoding/json"
	"errors"
	"io/fs"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"connectrpc.com/connect"
	"github.com/modelcontextprotocol/go-sdk/mcp"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/gen/factory/v1/factoryv1connect"
	"github.com/c18t-com/ai-node-factory/server/library"
)

//go:embed all:dist
var page embed.FS

const heartbeat = 20 * time.Second

type trialStep struct {
	id, file, text string
	agent          bool
}

var trialSteps = []trialStep{
	{id: "notes", file: "notes.md", text: "Write notes.md with one short sentence about cats."},
	{id: "agent", file: "sub.md", agent: true, text: "Give this step to a separate agent, with the Agent tool and " +
		"the model haiku. Tell it to write sub.md with the word sub, then to call next_step with finished: agent, " +
		"and to do nothing else. Once it is done, call next_step without finished."},
	{id: "approval"},
	{
		id:   "result",
		file: "result.md",
		text: "The developer answered: ANSWER. Write result.md with exactly that answer.",
	},
}

type trialRun struct {
	At     int    `json:"at"`
	Answer string `json:"answer"`
}

type trial struct {
	home string
	at   marker

	mu      sync.Mutex
	run     trialRun
	paused  bool
	stops   int
	changed chan struct{}
}

func (t *trial) step() trialStep {
	if t.run.At < len(trialSteps) {
		return trialSteps[t.run.At]
	}
	return trialStep{}
}

// save keeps the run on disk and wakes the pages and the calls that wait. The lock is held.
func (t *trial) save() error {
	close(t.changed)
	t.changed = make(chan struct{})
	return writeJSON(filepath.Join(t.home, "run.json"), t.run)
}

func writeJSON(path string, value any) error {
	data, err := json.Marshal(value)
	if err != nil {
		return err
	}
	return os.WriteFile(path, data, 0o600)
}

func (t *trial) log(what string, more map[string]any) {
	line, _ := json.Marshal(map[string]any{
		"t": time.Now().Format("15:04:05.000"), "what": what, "at": t.run.At, "more": more,
	})
	file, err := os.OpenFile(filepath.Join(t.home, "log.jsonl"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	_, _ = file.Write(append(line, '\n'))
	_ = file.Close()
}

type nextStepInput struct {
	Finished string `json:"finished,omitempty" jsonschema:"Name of the step just done"`
	Session  string `json:"session,omitempty"  jsonschema:"Filled by the plugin"`
	Agent    string `json:"agent,omitempty"    jsonschema:"Filled by the plugin"`
}

func (t *trial) nextStep(
	ctx context.Context,
	req *mcp.CallToolRequest,
	in nextStepInput,
) (*mcp.CallToolResult, any, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.log("next_step", map[string]any{"finished": in.Finished, "session": in.Session != "", "agent": in.Agent != ""})
	path := markerPath(t.home, in.Session)
	if err := writeJSON(path, t.at); err != nil {
		return nil, nil, err
	}
	t.paused, t.stops = false, 0
	if in.Finished != "" && in.Finished == t.step().id && in.Finished != "approval" {
		t.run.At++
	}
	if err := t.save(); err != nil {
		return nil, nil, err
	}
	if err := t.waitForAnswer(ctx, req); err != nil {
		t.log("cut", nil)
		return nil, nil, err
	}
	now := t.step()
	text := "The workflow is finished. You can stop."
	if now.id == "" {
		_ = os.Remove(path)
	} else {
		text = "Step \"" + now.id + "\". " + strings.ReplaceAll(now.text, "ANSWER", t.run.Answer) +
			" Then call next_step with finished: " + now.id + "."
	}
	t.log("gives", map[string]any{"step": now.id})
	return &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: text}}}, nil, nil
}

// waitForAnswer returns once no approval is pending. The lock is held, except while it waits.
func (t *trial) waitForAnswer(ctx context.Context, req *mcp.CallToolRequest) error {
	beat := time.NewTicker(heartbeat)
	defer beat.Stop()
	for progress := 1.0; t.step().id == "approval"; {
		changed := t.changed
		t.mu.Unlock()
		var err error
		select {
		case <-changed:
		case <-ctx.Done():
			err = ctx.Err()
		case <-beat.C:
			// Without a sign of life, Claude Code cuts a call that waits.
			if token := req.Params.GetProgressToken(); token != nil {
				_ = req.Session.NotifyProgress(
					ctx,
					&mcp.ProgressNotificationParams{ProgressToken: token, Progress: progress},
				)
				progress++
			}
		}
		t.mu.Lock()
		if err != nil {
			return err
		}
	}
	return nil
}

func (t *trial) WatchTrial(
	ctx context.Context,
	_ *connect.Request[factoryv1.WatchTrialRequest],
	out *connect.ServerStream[factoryv1.WatchTrialResponse],
) error {
	for {
		t.mu.Lock()
		step, changed := t.step().id, t.changed
		t.mu.Unlock()
		if err := out.Send(&factoryv1.WatchTrialResponse{Step: step, Waiting: step == "approval"}); err != nil {
			return err
		}
		select {
		case <-changed:
		case <-ctx.Done():
			return nil
		}
	}
}

func (t *trial) AnswerTrial(
	_ context.Context, req *connect.Request[factoryv1.AnswerTrialRequest],
) (*connect.Response[factoryv1.AnswerTrialResponse], error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.step().id != "approval" {
		return nil, connect.NewError(connect.CodeFailedPrecondition, errors.New("no step waits for an answer"))
	}
	t.run.Answer = req.Msg.GetAnswer()
	t.run.At++
	t.log("answered", nil)
	return connect.NewResponse(&factoryv1.AnswerTrialResponse{}), t.save()
}

func (t *trial) hook(w http.ResponseWriter, r *http.Request) {
	if r.Header.Get("Authorization") != "Bearer "+t.at.Secret {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	var hook hookInput
	if err := json.NewDecoder(r.Body).Decode(&hook); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	answer := t.decide(hook)
	t.log(hook.Event, map[string]any{
		"tool": hook.Tool, "file": hook.ToolInput["file_path"], "agent": hook.AgentID != "", "says": answer,
	})
	if answer != nil {
		_ = json.NewEncoder(w).Encode(answer)
	}
}

func (t *trial) decide(hook hookInput) *hookAnswer {
	now := t.step()
	switch hook.Event {
	case "UserPromptSubmit", "Interrupt":
		t.paused = true
		return nil
	case "Stop":
		t.stops++
		if t.paused || now.id == "approval" || t.stops > 5 {
			return nil
		}
		return &hookAnswer{Decision: "block", Reason: "The workflow is not finished. Call next_step and carry on."}
	case "PreToolUse":
		if t.paused {
			return nil
		}
	default:
		return nil
	}
	allowed := false
	switch hook.Tool {
	case "Write", "Edit", "NotebookEdit":
		file, _ := hook.ToolInput["file_path"].(string)
		allowed = now.file != "" && filepath.Clean(file) == filepath.Join(hook.Folder, now.file) &&
			(hook.AgentID != "") == now.agent
	case "Agent":
		allowed = now.agent
	case "Skill":
		allowed = true
	}
	if allowed {
		return &hookAnswer{Specific: &permission{Event: hook.Event, Decision: "allow"}}
	}
	return &hookAnswer{Specific: &permission{
		Event: hook.Event, Decision: "deny",
		Reason: "This is not part of the current step. Call next_step to know what to do.",
	}}
}

// onlyOurPage refuses the pages of other sites, including under a name of theirs that leads to this machine.
func onlyOurPage(address string, routes http.Handler) http.Handler {
	sameOrigin := http.NewCrossOriginProtection().Handler(routes)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != address {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		sameOrigin.ServeHTTP(w, r)
	})
}

func serveTrial(home string) error {
	if err := os.MkdirAll(filepath.Join(home, "sessions"), 0o700); err != nil {
		return err
	}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return err
	}
	t := &trial{
		home:    home,
		at:      marker{Address: listener.Addr().String(), Secret: rand.Text()},
		changed: make(chan struct{}),
	}
	saved, err := os.ReadFile(filepath.Join(home, "run.json"))
	if err == nil {
		err = json.Unmarshal(saved, &t.run)
	}
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	dist, err := fs.Sub(page, "dist")
	if err != nil {
		return err
	}
	routes := http.NewServeMux()
	routes.Handle("/", http.FileServerFS(dist))
	workflows, err := library.Open(filepath.Join(home, "workflows"))
	if err != nil {
		return err
	}
	defer func() { _ = workflows.Close() }()
	routes.Handle(factoryv1connect.NewTrialServiceHandler(t))
	routes.Handle(newWorkflowHandler(workflows))
	routes.HandleFunc("POST /hook", t.hook)
	go func() { _ = http.Serve(listener, onlyOurPage(t.at.Address, routes)) }()
	if err := os.WriteFile(filepath.Join(home, "address"), []byte(t.at.Address), 0o600); err != nil {
		return err
	}
	t.log("up", nil)

	server := mcp.NewServer(&mcp.Implementation{Name: "ai-node-factory", Version: "0.0.0"}, nil)
	mcp.AddTool(server, &mcp.Tool{
		Name: "next_step",
		Description: "Gives the current step of the workflow. Once a step is done, call it with the name of that step. " +
			"It may wait for the developer.",
	}, t.nextStep)
	return server.Run(context.Background(), &mcp.StdioTransport{})
}
