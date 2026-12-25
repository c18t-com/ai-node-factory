package run

import (
	"cmp"
	"encoding/json"
	"path"
	"slices"
	"strings"
	"time"

	"google.golang.org/protobuf/types/known/timestamppb"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
)

// Verdict is the answer to an action of Claude.
type Verdict struct {
	// Allowed without the terminal asking again. When neither is set, Claude Code decides as in any session.
	Allowed bool
	// Refused says why, and what to do instead.
	Refused string
}

func deny(why string) Verdict { return Verdict{Refused: why} }

// Use is an action that Claude is about to do.
type Use struct {
	ID    string
	Tool  string
	Agent string
	// File is the target of an edit, from the folder of the run. It starts with .. outside of it.
	File string
	// Command is what runs, for a tool that is not known to be harmless.
	Command string
	// Unconfined is a command that leaves the sandbox of Claude Code.
	Unconfined bool
}

var (
	editing = []string{"Write", "Edit", "MultiEdit", "NotebookEdit"}
	// harmless tools change nothing by themselves: what a separate agent does is judged in turn.
	harmless = []string{
		"Read",
		"Glob",
		"Grep",
		"LSP",
		"ToolSearch",
		"WebFetch",
		"WebSearch",
		"Skill",
		"Agent",
		"Task",
		"SendMessage",
		"TodoWrite",
		"TaskCreate",
		"TaskUpdate",
		"TaskList",
		"TaskGet",
		"TaskOutput",
		"TaskStop",
		"BashOutput",
		"KillShell",
	}
	running = []string{"Bash", "PowerShell", "Monitor"}
)

// NewUse reads what a tool is about to do. inFolder gives a path from the folder of the run.
func NewUse(id, tool, agent string, input map[string]any, inFolder func(string) string) Use {
	u := Use{ID: id, Tool: tool, Agent: agent}
	text := func(name string) string {
		value, _ := input[name].(string)
		return value
	}
	switch {
	case slices.Contains(editing, tool):
		u.File = inFolder(cmp.Or(text("file_path"), text("notebook_path")))
	case slices.Contains(harmless, tool):
		if file := text("file_path"); file != "" {
			u.File = inFolder(file)
		}
	case slices.Contains(running, tool):
		u.Command = strings.TrimSpace(text("command"))
		u.Unconfined, _ = input["dangerouslyDisableSandbox"].(bool)
	default:
		arguments, _ := json.Marshal(input)
		u.Command = tool + " " + string(arguments)
	}
	return u
}

// Reads tells whether an action changes nothing, even through another agent.
func Reads(u Use) bool {
	return slices.Contains(harmless, u.Tool) && u.Tool != "Agent" && u.Tool != "Task"
}

// Judge tells whether the current step allows an action.
func Judge(r *factoryv1.Run, u Use) Verdict {
	if slices.Contains(harmless, u.Tool) {
		return Verdict{}
	}
	switch r.GetPause() {
	case factoryv1.Pause_PAUSE_UNSPECIFIED:
	case factoryv1.Pause_PAUSE_TERMINAL:
		return Verdict{}
	default:
		return deny("The developer paused the run. Do nothing more, and call listen to wait until it goes on.")
	}
	if u.Tool == "AskUserQuestion" {
		return deny("The developer reads the page, not the terminal. Call the tool ask of ai-node-factory instead.")
	}
	if Needs(r) != Claude {
		return deny("The run waits and nothing can be changed meanwhile. Call listen to know when it goes on.")
	}
	if u.Agent == "" && !Doing(r, "") {
		return deny("This step is done by a separate agent. Call listen to wait for it.")
	}
	if !Current(r).GetGiven() && r.GetRevision() == nil {
		return deny("Call current_step first, to know what this step allows.")
	}
	if slices.Contains(editing, u.Tool) {
		return judgeFile(r, u.File)
	}
	switch rule, why := commandRule(r, u.Agent, u.Command); rule {
	case allowed:
		// The developer accepted the command, not that it leaves the sandbox: Claude Code asks about that.
		return Verdict{Allowed: !u.Unconfined}
	case refused:
		return deny(why)
	default:
		return deny(
			"The developer has to accept this command first. Call ask_to_run with exactly this command and why you " +
				"need it, then run it once it is accepted.",
		)
	}
}

func judgeFile(r *factoryv1.Run, file string) Verdict {
	if revision := r.GetRevision(); revision != nil {
		if file == path.Clean(revision.GetPath()) {
			return Verdict{Allowed: !sensitive(file)}
		}
		return deny("Only the file " + revision.GetPath() + " may be changed now. Then call finish_step.")
	}
	c := current(r).GetClaude()
	switch {
	case c == nil:
		return deny("No file may be changed at this step. Call current_step to know what to do.")
	case c.GetDocument() != "" && file == path.Clean(c.GetDocument()):
		return Verdict{Allowed: !sensitive(file)}
	case c.GetFiles() == factoryv1.FileRule_FILE_RULE_NONE:
		return deny("No file may be changed at this step. Go on without changing any.")
	case c.GetFiles() == factoryv1.FileRule_FILE_RULE_SOME &&
		!slices.ContainsFunc(c.GetPaths(), func(pattern string) bool { return covers(pattern, file) }):
		return deny(
			"This file may not be changed at this step. You may change: " + strings.Join(c.GetPaths(), ", ") + ".",
		)
	default:
		return Verdict{Allowed: !sensitive(file)}
	}
}

// sensitive files are allowed by the step, but Claude Code protects them by itself: it decides. Some disks do not tell
// capitals apart, and Windows ignores what ends a name.
func sensitive(file string) bool {
	if path.IsAbs(file) || strings.HasPrefix(file, "..") {
		return true
	}
	return slices.ContainsFunc(strings.Split(file, "/"), func(name string) bool {
		name, _, _ = strings.Cut(name, ":")
		return slices.Contains([]string{".git", ".claude", ".mcp.json"}, strings.ToLower(strings.TrimRight(name, ". ")))
	})
}

// covers tells whether a file is the one listed, or in the folder listed. ** stands for any folders.
func covers(pattern, file string) bool {
	pattern = strings.TrimSpace(pattern)
	if pattern == "" || strings.HasPrefix(file, "../") {
		return false
	}
	folder := strings.HasSuffix(pattern, "/")
	parts := strings.Split(path.Clean(pattern), "/")
	names := strings.Split(file, "/")
	if parts[0] == "." {
		return true
	}
	return matches(parts, names) ||
		(folder || !strings.ContainsAny(pattern, "*?[")) && matches(append(parts, "**"), names)
}

func matches(parts, names []string) bool {
	if len(parts) == 0 {
		return len(names) == 0
	}
	if parts[0] == "**" {
		for i := range len(names) + 1 {
			if matches(parts[1:], names[i:]) {
				return true
			}
		}
		return false
	}
	if len(names) == 0 {
		return false
	}
	ok, err := path.Match(parts[0], names[0])
	return err == nil && ok && matches(parts[1:], names[1:])
}

type rule int

const (
	asked rule = iota
	allowed
	refused
)

func commandRule(r *factoryv1.Run, agent, command string) (rule, string) {
	c := current(r).GetClaude()
	switch {
	case Needs(r) != Claude:
		return refused, "The run waits: no command may run now. Call listen to know when it goes on."
	case r.GetRevision() != nil:
		return refused, "Only change the file that the developer asked about. No command may run."
	case agent == "" && !Doing(r, ""):
		return refused, "This step is done by a separate agent. Call listen to wait for it."
	case c == nil:
		return refused, "No command may run at this step. Call current_step to know what to do."
	case c.GetCommands() == factoryv1.CommandRule_COMMAND_RULE_REFUSE:
		return refused, "No command may run at this step. Go on without it."
	}
	same := func(listed string) bool { return strings.TrimSpace(listed) == strings.TrimSpace(command) }
	step := Current(r).GetStep()
	switch {
	case slices.ContainsFunc(c.GetAllowedCommands(), same),
		slices.ContainsFunc(r.GetGrants(), func(g *factoryv1.Grant) bool {
			return g.GetStep() == step && same(g.GetCommand())
		}),
		c.GetCommands() == factoryv1.CommandRule_COMMAND_RULE_RUN && c.GetFiles() == factoryv1.FileRule_FILE_RULE_UNSPECIFIED:
		return allowed, ""
	}
	return asked, ""
}

// Began keeps an action that was allowed.
func Began(r *factoryv1.Run, u Use, now time.Time) {
	r.Stops = 0
	if u.Command != "" {
		step := Current(r).GetStep()
		for i, g := range r.GetGrants() {
			if g.GetOnce() && g.GetStep() == step && strings.TrimSpace(g.GetCommand()) == u.Command {
				r.Grants = slices.Delete(r.GetGrants(), i, i+1)
				break
			}
		}
	}
	kind, target := factoryv1.Action_KIND_COMMAND, u.Command
	if u.File != "" {
		kind, target = factoryv1.Action_KIND_EDIT, u.File
	}
	visit := Current(r)
	visit.Actions = append(visit.GetActions(), &factoryv1.Action{
		Id: u.ID, Kind: kind, Target: target, At: timestamppb.New(now),
	})
}

// Did keeps how an action ended, and the files that were read.
func Did(r *factoryv1.Run, u Use, failed bool, added, removed uint32, now time.Time) {
	outcome := factoryv1.Action_OUTCOME_DONE
	if failed {
		outcome = factoryv1.Action_OUTCOME_FAILED
	}
	for _, v := range slices.Backward(r.GetVisits()) {
		for _, a := range v.GetActions() {
			if a.GetId() == u.ID && u.ID != "" {
				a.Outcome, a.Added, a.Removed = outcome, added, removed
				return
			}
		}
	}
	if visit := Current(r); visit != nil && u.Tool == "Read" && u.File != "" {
		visit.Actions = append(visit.GetActions(), &factoryv1.Action{
			Id: u.ID, Kind: factoryv1.Action_KIND_READ, Target: u.File, At: timestamppb.New(now), Outcome: outcome,
		})
	}
}

// Wrote keeps a new version of a file written for the developer. copy is the name of the copy kept with the run.
func Wrote(r *factoryv1.Run, step, file, copied string, now time.Time) {
	version := &factoryv1.Document_Version{At: timestamppb.New(now), Copy: copied}
	for _, d := range r.GetDocuments() {
		if d.GetPath() == file {
			d.Versions, d.Gone = append(d.GetVersions(), version), false
			return
		}
	}
	r.Documents = append(r.GetDocuments(), &factoryv1.Document{
		Path: file, Step: step, Versions: []*factoryv1.Document_Version{version},
	})
}
