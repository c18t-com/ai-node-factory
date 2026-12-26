package main

import (
	"cmp"
	"encoding/json"
	"net/http"
	"path"
	"slices"
	"strings"
	"time"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/run"
)

// forOurs only lets through the programs that read the secret in the files of the developer: hooks and other sessions.
func (a *app) forOurs(do http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		secret, _ := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		if !same(secret, a.site.hookSecret) {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		do(w, r)
	}
}

// hook answers the hooks of the session, which only ask while a run is in progress.
func (a *app) hook(w http.ResponseWriter, r *http.Request) {
	var h hookInput
	if err := json.NewDecoder(r.Body).Decode(&h); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	said, err := a.decide(h)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if said != nil {
		_ = json.NewEncoder(w).Encode(said)
	}
}

func (a *app) decide(h hookInput) (*hookAnswer, error) {
	if h.Event == "Interrupt" || h.Event == "UserPromptSubmit" && byDeveloper(h.Prompt) {
		// What the session was answering is over. An interruption also ends its agents.
		if err := a.drop(
			func(q *question) bool { return q.given && (!q.apart || h.Event == "Interrupt") },
		); err != nil {
			return nil, err
		}
	}
	r := a.followed(h.AgentID)
	use := run.NewUse(h.ToolUseID, h.Tool, h.AgentID, h.ToolInput, func(file string) string {
		return inFolder(cmp.Or(r.GetFolder(), a.folder), file)
	})
	if q := a.answering(h.AgentID); q != nil {
		return a.guard(q, h, use)
	}
	if r == nil {
		return nil, nil
	}
	switch h.Event {
	case "UserPromptSubmit":
		if !byDeveloper(h.Prompt) {
			return nil, nil
		}
		return nil, a.changeLocked(r.GetId(), func(r *factoryv1.Run) error {
			run.PauseRun(r, factoryv1.Pause_PAUSE_TERMINAL)
			return nil
		})
	case "Interrupt":
		return nil, a.changeLocked(r.GetId(), func(r *factoryv1.Run) error {
			run.PauseRun(r, factoryv1.Pause_PAUSE_TERMINAL)
			return nil
		})
	case "PermissionRequest":
		a.inTerminal[r.GetId()] = strings.TrimSpace(use.Command + use.File)
		a.tell()
		return nil, nil
	case "Stop", "SubagentStop":
		return a.stopped(r, h)
	case "PreToolUse":
		return a.judge(r, use)
	case "PostToolUse", "PostToolUseFailure":
		return a.did(r, use, h)
	}
	return nil, nil
}

// byDeveloper leaves aside what Claude Code and the plugin submit, and the start of the skill.
func byDeveloper(prompt string) bool {
	prompt = strings.TrimSpace(prompt)
	return !slices.ContainsFunc([]string{"<task-notification", wakeUp, "/ai-node-factory"}, func(start string) bool {
		return strings.HasPrefix(prompt, start)
	})
}

func (a *app) stopped(r *factoryv1.Run, h hookInput) (*hookAnswer, error) {
	// Any other agent may stop: those of the step are only helped by it.
	if h.AgentID != "" && h.AgentID != r.GetWorker() && h.AgentID != r.GetFollower() || !run.Doing(r, h.AgentID) {
		return nil, nil
	}
	back := ""
	err := a.changeLocked(r.GetId(), func(r *factoryv1.Run) error {
		back = run.Stopped(r, time.Now())
		return nil
	})
	if err != nil || back == "" {
		return nil, err
	}
	return &hookAnswer{Decision: "block", Reason: back}, nil
}

func (a *app) judge(r *factoryv1.Run, use run.Use) (*hookAnswer, error) {
	verdict := run.Judge(r, use)
	delete(a.inTerminal, r.GetId())
	specific := &specificAnswer{Event: "PreToolUse"}
	switch {
	case verdict.Refused != "":
		specific.Decision, specific.Reason = "deny", verdict.Refused
	case verdict.Allowed || use.File != "" && use.Tool != "Read":
		if verdict.Allowed {
			specific.Decision = "allow"
		}
		if r.GetPause() != factoryv1.Pause_PAUSE_UNSPECIFIED {
			return nil, nil
		}
		if err := a.changeLocked(r.GetId(), func(r *factoryv1.Run) error {
			run.Began(r, use, time.Now())
			return nil
		}); err != nil {
			return nil, err
		}
	default:
		return nil, nil
	}
	return &hookAnswer{Specific: specific}, nil
}

func (a *app) did(r *factoryv1.Run, use run.Use, h hookInput) (*hookAnswer, error) {
	delete(a.inTerminal, r.GetId())
	added, removed := changedLines(h)
	err := a.changeLocked(r.GetId(), func(r *factoryv1.Run) error {
		run.Did(r, use, h.Event == "PostToolUseFailure", added, removed, time.Now())
		if use.File == "" || use.Tool == "Read" {
			return nil
		}
		for _, s := range r.GetWorkflow().GetSteps() {
			if document := s.GetClaude().GetDocument(); document != "" && path.Clean(document) == use.File {
				a.keepVersion(r, s.GetId(), document)
				return nil
			}
		}
		for _, d := range r.GetDocuments() {
			if d.GetPath() == use.File {
				a.keepVersion(r, d.GetStep(), use.File)
				return nil
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	// What the developer wrote meanwhile reaches Claude with the result of its action.
	texts, err := a.mail(h.AgentID)
	if err != nil || texts == "" {
		return nil, err
	}
	a.tell()
	return &hookAnswer{Specific: &specificAnswer{Event: h.Event, Context: texts}}, nil
}

// changedLines counts the lines that an edit added and removed.
func changedLines(h hookInput) (added, removed uint32) {
	var response struct {
		Patch []struct {
			Lines []string `json:"lines"`
		} `json:"structuredPatch"`
	}
	_ = json.Unmarshal(h.ToolResponse, &response)
	for _, part := range response.Patch {
		for _, line := range part.Lines {
			switch {
			case strings.HasPrefix(line, "+"):
				added++
			case strings.HasPrefix(line, "-"):
				removed++
			}
		}
	}
	if content, ok := h.ToolInput["content"].(string); ok && len(response.Patch) == 0 && content != "" {
		added = uint32(len(slices.Collect(strings.Lines(content))))
	}
	return added, removed
}
