package main

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"connectrpc.com/connect"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/workflow"
)

func mkdir(t *testing.T, folder string) string {
	t.Helper()
	if err := os.MkdirAll(folder, 0o700); err != nil {
		t.Fatal(err)
	}
	return folder
}

// one is a workflow whose only work is a Claude step named a, before b.
func one(set func(*factoryv1.ClaudeStep)) *factoryv1.Workflow {
	return flow("start > a, a > b, b > end", claude("a", set))
}

func TestClaudeStep(t *testing.T) {
	t.Parallel()
	t.Run("workflow-steps: Point ignored", func(t *testing.T) {
		start := &factoryv1.Step{Id: "start", Name: "Start", Kind: &factoryv1.Step_Start{
			Start: &factoryv1.Start{Mentions: []string{"who it is for"}},
		}}
		_, first := on(t, flow("start > a, a > end", start))
		has(t, first, "Do a.")
	})
	t.Run("workflow-steps: Instructions received", func(t *testing.T) {
		s, _ := on(t, flow("start > a, a > b, b > end"))
		second := s.call("finish_step", map[string]any{"step": "a", "result": "The table is ready"}, "")
		has(t, second, "Step b", "Do b.", request, "The table is ready")
	})
	t.Run("workflow-steps: Notes stay private", func(t *testing.T) {
		w := one(nil)
		w.GetSteps()[0].Note = "Ask Camille"
		_, first := on(t, w)
		has(t, first, "Do a.")
		hasNot(t, first, "Ask Camille")
	})
	conditions := func(c *factoryv1.ClaudeStep) { c.Conditions = []string{"It builds", "It is short"} }
	met := func(names ...string) map[string]any {
		all := []map[string]any{}
		for _, name := range names {
			all = append(all, map[string]any{"condition": name, "how": "I checked"})
		}
		return map[string]any{"step": "a", "result": "done", "conditions": all}
	}
	t.Run("workflow-steps: Every condition is met", func(t *testing.T) {
		s, first := on(t, one(conditions))
		has(t, first, "It builds", "It is short")
		has(t, s.call("finish_step", met("It builds", "It is short"), ""), "Do b.")
	})
	t.Run("workflow-steps: A condition is left out", func(t *testing.T) {
		s, _ := on(t, one(conditions))
		text := s.call("finish_step", met("It builds"), "")
		has(t, text, `this condition is met: "It is short"`)
		s.isAt("a")
	})
	document := func(c *factoryv1.ClaudeStep) {
		c.Document, c.Files = "docs/plan.md", factoryv1.FileRule_FILE_RULE_NONE
	}
	t.Run("workflow-steps: File written", func(t *testing.T) {
		s, _ := on(t, one(document))
		if did := s.write("docs/plan.md", ""); did.Refused != "" {
			t.Fatal(did.Refused)
		}
		has(t, s.call("finish_step", finish("a"), ""), "Do b.")
		if d := s.view(s.run).
			GetRun().
			GetDocuments(); len(d) != 1 || d[0].GetPath() != "docs/plan.md" ||
			len(d[0].GetVersions()) != 1 {
			t.Errorf("got the files %v; want the plan", d)
		}
	})
	t.Run("workflow-steps: File missing", func(t *testing.T) {
		s, _ := on(t, one(document))
		has(t, s.call("finish_step", finish("a"), ""), "write the file docs/plan.md first")
		s.isAt("a")
	})
	t.Run("workflow-steps: Questions allowed", func(t *testing.T) {
		s, _ := on(t, one(nil))
		asking := s.calls("ask", map[string]any{"question": "Which one?"}, "")
		if got := s.asked(s.run).GetQuestion().GetText(); got != "Which one?" {
			t.Errorf("the developer is asked %q", got)
		}
		s.waits(asking)
		s.mustAnswer(&factoryv1.Answer{Text: "The first"})
		has(t, s.answered(asking), "The first")
	})
	t.Run("workflow-steps: Questions not allowed", func(t *testing.T) {
		s, _ := on(t, one(func(c *factoryv1.ClaudeStep) { c.NoQuestions = new(true) }))
		has(
			t,
			s.call("ask", map[string]any{"question": "Which one?"}, ""),
			"Decide by yourself",
			"say what you assumed",
		)
		if asks := s.view(s.run).GetRun().GetAsks(); len(asks) != 0 {
			t.Errorf("the developer is asked %v", asks)
		}
	})
	t.Run("workflow-steps: Skill named", func(t *testing.T) {
		_, first := on(t, one(func(c *factoryv1.ClaudeStep) { c.Skills = []string{"tdd"} }))
		has(t, first, "Skills to use for this step\n\n- tdd")
	})
	t.Run("workflow-steps: Final report", func(t *testing.T) {
		s, _ := on(t, flow("start > a, a > end", &factoryv1.Step{Id: "end", Name: "End", Kind: &factoryv1.Step_End{
			End: &factoryv1.End{Report: "how to try it"},
		}}))
		has(t, s.call("finish_step", finish("a"), ""), "report", "how to try it")
		s.calls("finish_step", map[string]any{"step": "end", "result": "Open the orders and click Export"}, "")
		v := s.becomes(s.run, "finished", func(v *factoryv1.WatchRunResponse) bool {
			return v.GetState() == factoryv1.RunState_RUN_STATE_FINISHED
		})
		if got := v.GetRun().GetReport(); got != "Open the orders and click Export" {
			t.Errorf("got the report %q", got)
		}
	})
	t.Run("workflow-steps: Several ends", func(t *testing.T) {
		s, _ := on(
			t,
			flow(
				"start > which, which.small > end, which.big > end2",
				intersection("which", &factoryv1.Intersection{}),
			),
		)
		s.calls("choose_path", choose("small"), "")
		s.becomes(s.run, "finished", func(v *factoryv1.WatchRunResponse) bool {
			return v.GetState() == factoryv1.RunState_RUN_STATE_FINISHED
		})
	})
}

func TestCommandsOfAStep(t *testing.T) {
	t.Parallel()
	ask, free := factoryv1.CommandRule_COMMAND_RULE_UNSPECIFIED, factoryv1.CommandRule_COMMAND_RULE_RUN
	rule := func(rule factoryv1.CommandRule, allowed ...string) *factoryv1.Workflow {
		return one(func(c *factoryv1.ClaudeStep) { c.Commands, c.AllowedCommands = rule, allowed })
	}
	t.Run("workflow-steps: Ask me each time", func(t *testing.T) {
		s, _ := on(t, rule(ask))
		if s.bash("echo > installed", "").Refused == "" || s.exists("installed") {
			t.Fatal("it ran before it was accepted")
		}
		asking := s.calls("ask_to_run", map[string]any{"command": "echo > installed", "why": "To install"}, "")
		s.mustAnswer(&factoryv1.Answer{Choice: factoryv1.Choice_CHOICE_ALLOW})
		has(t, s.answered(asking), "accepts")
		if did := s.bash("echo > installed", ""); did.Refused != "" || did.Asks || !s.exists("installed") {
			t.Errorf("got %+v; want it to run", did)
		}
	})
	t.Run("workflow-steps: Always allowed", func(t *testing.T) {
		s, _ := on(t, rule(ask, "echo test"))
		if did := s.bash("echo test", ""); did.Refused != "" || did.Asks {
			t.Errorf("got %+v; want it to run without asking", did)
		}
	})
	t.Run("workflow-steps: Allowed command with something added", func(t *testing.T) {
		s, _ := on(t, rule(ask, "echo test"))
		command := "echo test && echo > removed"
		if s.bash(command, "").Refused == "" || s.exists("removed") {
			t.Fatal("it ran before it was accepted")
		}
		s.calls("ask_to_run", map[string]any{"command": command, "why": "To clean"}, "")
		if got := s.asked(s.run).GetCommand().GetCommand(); got != command {
			t.Errorf("the developer is asked about %q; want %q", got, command)
		}
	})
	t.Run("workflow-steps: Run without asking", func(t *testing.T) {
		s, _ := on(t, rule(free))
		if did := s.bash("echo > made", ""); did.Refused != "" || did.Asks || !s.exists("made") {
			t.Errorf("got %+v; want it to run without asking", did)
		}
	})
	t.Run("workflow-steps: Never run any", func(t *testing.T) {
		s, _ := on(t, rule(factoryv1.CommandRule_COMMAND_RULE_REFUSE, "echo test"))
		has(t, s.bash("echo test", "").Refused, "No command may run at this step")
	})
}

func TestFilesOfAStep(t *testing.T) {
	t.Parallel()
	files := func(t *testing.T, rule factoryv1.FileRule) *session {
		s, _ := on(t, one(func(c *factoryv1.ClaudeStep) { c.Files, c.Paths = rule, []string{"src/checkout/**"} }))
		return s
	}
	made := func(t *testing.T, s *session, file string) {
		t.Helper()
		if did := s.write(file, ""); did.Refused != "" || did.Asks || !s.exists(file) {
			t.Errorf("got %+v; want the edit to be made", did)
		}
	}
	t.Run("workflow-steps: Any file", func(t *testing.T) { made(t, files(t, 0), "any/where.ts") })
	t.Run("workflow-steps: Listed file", func(t *testing.T) {
		made(t, files(t, factoryv1.FileRule_FILE_RULE_SOME), "src/checkout/cart.ts")
	})
	t.Run("workflow-steps: File not listed", func(t *testing.T) {
		s := files(t, factoryv1.FileRule_FILE_RULE_SOME)
		has(t, s.write("src/home.ts", "").Refused, "You may change: src/checkout/**")
		// The same file by other names.
		mkdir(t, filepath.Join(s.Folder, "src/checkout"))
		has(t, s.write("src/checkout/../home.ts", "").Refused, "You may change")
		if err := os.Symlink("..", filepath.Join(s.Folder, "src/checkout/up")); err != nil {
			t.Fatal(err)
		}
		has(t, s.write("src/checkout/up/home.ts", "").Refused, "You may change")
		if s.exists("src/home.ts") {
			t.Error("the file was written")
		}
	})
	t.Run("workflow-steps: Read only", func(t *testing.T) {
		s := files(t, factoryv1.FileRule_FILE_RULE_NONE)
		has(t, s.write("src/checkout/cart.ts", "").Refused, "No file may be changed")
		if s.exists("src/checkout/cart.ts") {
			t.Error("the file was written")
		}
	})
	t.Run("files outside the project or that Claude Code protects are left to its own rules", func(t *testing.T) {
		s := files(t, 0)
		if err := os.Symlink("../made.txt", filepath.Join(s.Folder, "leads-out")); err != nil {
			t.Fatal(err)
		}
		for _, file := range []string{
			"../outside.txt", ".claude/settings.json", ".git/hooks/pre-commit", ".GIT/config", ".Claude/settings.json", "leads-out",
		} {
			if did := s.write(file, ""); did.Refused != "" || !did.Asks {
				t.Errorf("%s: got %+v; want Claude Code to decide", file, did)
			}
		}
	})
}

func TestWhatAStepDoesNotUnlock(t *testing.T) {
	t.Parallel()
	t.Run("a file to read that Claude Code protects", func(t *testing.T) {
		s, _ := on(t, one(func(c *factoryv1.ClaudeStep) { c.Document = ".claude/settings.json" }))
		if did := s.write(".claude/settings.json", ""); did.Refused != "" || !did.Asks {
			t.Errorf("got %+v; want Claude Code to decide", did)
		}
	})
	t.Run("a file to read outside the project", func(t *testing.T) {
		s := begin(t, t.TempDir(), t.TempDir())
		id := s.imports(one(func(c *factoryv1.ClaudeStep) { c.Document = "../secret.md" }))
		if _, err := s.runs.StartRun(t.Context(), connect.NewRequest(&factoryv1.StartRunRequest{
			Workflow: id, Request: request,
		})); err == nil {
			t.Error("the run started")
		}
	})
	t.Run("leaving the sandbox of Claude Code", func(t *testing.T) {
		s, _ := on(t, one(func(c *factoryv1.ClaudeStep) { c.AllowedCommands = []string{"echo test"} }))
		did := s.do("Bash", map[string]any{"command": "echo test", "dangerouslyDisableSandbox": true}, "")
		if did.Refused != "" || !did.Asks {
			t.Errorf("got %+v; want Claude Code to decide", did)
		}
	})
}

func TestSeparateAgent(t *testing.T) {
	t.Parallel()
	opus := func(c *factoryv1.ClaudeStep) { c.Model = factoryv1.Model_MODEL_OPUS }
	second := func(set func(*factoryv1.ClaudeStep)) *factoryv1.Workflow {
		return flow("start > a, a > b, b > c, c > d, d > end", claude("c", set))
	}
	t.Run("workflow-steps: Same as session", func(t *testing.T) {
		_, first := on(t, one(nil))
		has(t, first, "Do a.")
		hasNot(t, first, "separate agent")
	})
	t.Run("workflow-steps: Another model", func(t *testing.T) {
		_, first := on(t, one(opus))
		has(t, first, "separate agent", "the model opus")
		hasNot(t, first, "Do a.")
	})
	t.Run("workflow-steps: Last result only", func(t *testing.T) {
		s, _ := on(t, second(func(c *factoryv1.ClaudeStep) { c.FreshMemory = new(true) }))
		s.call("finish_step", map[string]any{"step": "a", "result": "apple"}, "")
		handed := s.call("finish_step", map[string]any{"step": "b", "result": "banana"}, "")
		given := s.call("current_step", key(t, handed), "agent")
		has(t, given, request, "banana", "Do c.")
		hasNot(t, given, "apple")
	})
	t.Run("workflow-steps: Same rules for the separate agent", func(t *testing.T) {
		s, handed := on(t, one(func(c *factoryv1.ClaudeStep) {
			opus(c)
			c.Files, c.Paths = factoryv1.FileRule_FILE_RULE_SOME, []string{"src/"}
		}))
		s.call("current_step", key(t, handed), "agent")
		has(t, s.write("other.txt", "agent").Refused, "You may change: src/")
		if s.exists("other.txt") {
			t.Error("the file was written")
		}
		if did := s.write("src/a", "agent"); did.Refused != "" {
			t.Error(did.Refused)
		}
	})
	t.Run("the session waits for the agent, then goes on", func(t *testing.T) {
		s, handed := on(t, one(opus))
		has(t, s.write("any.txt", "").Refused, "separate agent")
		listening := s.calls("listen", nil, "")
		s.call("current_step", key(t, handed), "agent")
		s.waits(listening)
		has(t, s.call("finish_step", finish("a"), ""), "separate agent")
		if said := s.hook("SubagentStop", map[string]any{"agent_id": "agent"}); said.Decision != "block" {
			t.Errorf("got %+v; want the agent to go on", said)
		}
		has(t, s.call("finish_step", finish("a"), "agent"), "Your work is done")
		has(t, s.answered(listening), "Do b.")
	})
}

func TestWorkflowSettings(t *testing.T) {
	t.Parallel()
	with := func(all *factoryv1.ClaudeStep, w *factoryv1.Workflow) *factoryv1.Workflow {
		w.Settings = all
		return w
	}
	free, ask := factoryv1.CommandRule_COMMAND_RULE_RUN, factoryv1.CommandRule_COMMAND_RULE_ASK
	opus := factoryv1.Model_MODEL_OPUS
	t.Run("workflow-steps: Step that follows the workflow", func(t *testing.T) {
		s, handed := on(t, with(&factoryv1.ClaudeStep{Model: opus, Files: factoryv1.FileRule_FILE_RULE_NONE}, one(nil)))
		has(t, handed, "separate agent", "the model opus")
		s.call("current_step", key(t, handed), "agent")
		has(t, s.write("a.txt", "agent").Refused, "No file may be changed")
	})
	t.Run("workflow-steps: Step with its own choice", func(t *testing.T) {
		s, _ := on(
			t,
			with(&factoryv1.ClaudeStep{Commands: free}, one(func(c *factoryv1.ClaudeStep) { c.Commands = ask })),
		)
		has(t, s.bash("echo test", "").Refused, "accept this command first")
		s.call("finish_step", finish("a"), "")
		if did := s.bash("echo test", ""); did.Refused != "" || did.Asks {
			t.Errorf("got %+v; want it run at the other step", did)
		}
	})
	t.Run("workflow-steps: Back to the session", func(t *testing.T) {
		_, first := on(t, with(&factoryv1.ClaudeStep{Model: opus}, one(func(c *factoryv1.ClaudeStep) {
			c.Model = factoryv1.Model_MODEL_SESSION
		})))
		has(t, first, "Do a.")
		hasNot(t, first, "separate agent")
	})
	t.Run("workflow-steps: Commands and skills added up", func(t *testing.T) {
		s, first := on(t, with(
			&factoryv1.ClaudeStep{AllowedCommands: []string{"echo all"}, Skills: []string{"tdd"}},
			one(func(c *factoryv1.ClaudeStep) { c.AllowedCommands, c.Skills = []string{"echo own"}, []string{"pr"} }),
		))
		has(t, first, "tdd", "pr")
		for _, command := range []string{"echo all", "echo own"} {
			if did := s.bash(command, ""); did.Refused != "" || did.Asks {
				t.Errorf("got %+v for %q; want it run", did, command)
			}
		}
		has(t, s.bash("echo other", "").Refused, "accept this command first")
	})
	t.Run("workflow-steps: Files listed by the workflow", func(t *testing.T) {
		s, _ := on(t, with(&factoryv1.ClaudeStep{
			Files: factoryv1.FileRule_FILE_RULE_SOME, Paths: []string{"docs"},
		}, one(nil)))
		if did := s.write("docs/plan.md", ""); did.Refused != "" {
			t.Error(did.Refused)
		}
		has(t, s.write("main.go", "").Refused, "You may change: docs")
	})
	t.Run("workflow-steps: Workflow saved before these settings", func(t *testing.T) {
		// As version 0.1.0 wrote it.
		w, err := workflow.Parse([]byte(`{"name": "Old", "description": "", "groups": [], "steps": [
			{"id": "start", "start": {}}, {"id": "end", "end": {}},
			{"id": "a", "name": "Step a", "claude": {"instructions": "Do a.", "skills": ["tdd"]}},
			{"id": "b", "name": "Step b", "claude": {"instructions": "Do b.", "noQuestions": true, "freshMemory": true,
				"commands": "COMMAND_RULE_REFUSE", "files": "FILE_RULE_NONE", "model": "MODEL_HAIKU"}}
		], "links": [{"from": "start", "output": "out", "to": "a"}, {"from": "a", "output": "out", "to": "b"},
			{"from": "b", "output": "out", "to": "end"}]}`))
		if err != nil {
			t.Fatal(err)
		}
		s, first := on(t, w)
		has(t, first, "Do a.", "tdd")
		if did := s.write("a.txt", ""); did.Refused != "" {
			t.Error(did.Refused)
		}
		has(t, s.bash("echo test", "").Refused, "accept this command first")
		handed := s.call("finish_step", finish("a"), "")
		has(t, handed, "the model haiku")
		has(t, s.call("current_step", key(t, handed), "agent"), "Do b.")
		has(t, s.write("b.txt", "agent").Refused, "No file may be changed")
		if did := s.bash("echo test", "agent"); did.Refused == "" {
			t.Error("the command ran")
		}
		if !workflow.Step(s.view(s.run).GetRun().GetWorkflow(), "b").GetClaude().GetNoQuestions() {
			t.Error("the step may ask questions")
		}
	})
	t.Run("workflow-steps: Changed during a run", func(t *testing.T) {
		s, _ := on(t, one(nil))
		s.edits(
			s.flow,
			&factoryv1.Edit{Change: &factoryv1.Edit_SetSettings{SetSettings: &factoryv1.ClaudeStep{Model: opus}}},
		)
		next := s.call("finish_step", finish("a"), "")
		has(t, next, "Do b.")
		hasNot(t, next, "separate agent")
	})
	t.Run("workflow-steps: Workflow run by another", func(t *testing.T) {
		s := begin(t, t.TempDir(), t.TempDir())
		inner := s.imports(flow("start > c, c > end"))
		s.starts(s.imports(with(&factoryv1.ClaudeStep{Model: opus},
			flow("start > other, other > end", another("other", &factoryv1.RunWorkflow{WorkflowId: inner})))), request)
		first := s.call("listen", nil, "")
		has(t, first, "Do c.")
		hasNot(t, first, "separate agent")
	})
	t.Run("workflow-steps: Commands allowed by an imported workflow", func(t *testing.T) {
		s := begin(t, t.TempDir(), t.TempDir())
		id := s.imports(with(&factoryv1.ClaudeStep{AllowedCommands: []string{"echo all"}}, one(nil)))
		res, err := s.runs.StartRun(
			t.Context(),
			connect.NewRequest(&factoryv1.StartRunRequest{Workflow: id, Request: request}),
		)
		if err != nil {
			t.Fatal(err)
		}
		if got := res.Msg.GetToAccept(); res.Msg.GetId() != "" || !slices.Equal(got, []string{"echo all"}) {
			t.Errorf("got the run %q and %q to accept; want the command only", res.Msg.GetId(), got)
		}
	})
	t.Run("workflow-steps: No file listed for the workflow", func(t *testing.T) {
		s := begin(t, t.TempDir(), t.TempDir())
		id := s.imports(with(&factoryv1.ClaudeStep{Files: factoryv1.FileRule_FILE_RULE_SOME}, one(nil)))
		var steps []string
		for _, p := range s.shows(id).GetProblems() {
			has(t, p.GetText(), "No file or folder is listed")
			steps = append(steps, p.GetStepId())
		}
		if !slices.Equal(steps, []string{"a", "b"}) {
			t.Errorf("got problems at %q; want both steps", steps)
		}
	})
}

func choose(path string) map[string]any {
	return map[string]any{"step": "which", "path": path, "reason": "It only changes a label", "sure": true}
}

func TestIntersection(t *testing.T) {
	t.Parallel()
	at := func(t *testing.T, i *factoryv1.Intersection) (*session, string) {
		return on(t, flow("start > which, which.small > a, which.big > b, a > end, b > end", intersection("which", i)))
	}
	unsure := func(path string) map[string]any {
		c := choose(path)
		c["sure"] = false
		return c
	}
	t.Run("workflow-steps: Path chosen", func(t *testing.T) {
		s, _ := at(t, &factoryv1.Intersection{})
		has(t, s.call("choose_path", choose("small"), ""), "Do a.")
		entry := s.view(s.run).GetRun().GetVisits()[1].GetEntries()[0]
		if !entry.GetChoice() || !strings.Contains(entry.GetText(), "It only changes a label") {
			t.Errorf("got %v; want the reason", entry)
		}
	})
	t.Run("workflow-steps: Unknown path", func(t *testing.T) {
		s, _ := at(t, &factoryv1.Intersection{})
		has(
			t,
			s.call("choose_path", choose("medium"), ""),
			"does not exist",
			"small (Small change)",
			"big (Big change)",
		)
		s.isAt("which")
	})
	t.Run("workflow-steps: Advice", func(t *testing.T) {
		_, first := at(t, &factoryv1.Intersection{Advice: "Count the files"})
		has(t, first, "Count the files", "It is a small change", "It is a big change")
	})
	t.Run("workflow-steps: What Claude looks at", func(t *testing.T) {
		_, first := at(t, &factoryv1.Intersection{LooksAt: []factoryv1.Source{factoryv1.Source_SOURCE_REQUEST}})
		has(t, first, "Judge from the request alone.")
	})
	t.Run("workflow-steps: Ask me to choose", func(t *testing.T) {
		s, _ := at(t, &factoryv1.Intersection{})
		choosing := s.calls("choose_path", unsure("small"), "")
		if paths := s.asked(s.run).GetHesitation().GetPaths(); len(paths) != 2 {
			t.Errorf("the developer chooses between %v", paths)
		}
		s.mustAnswer(&factoryv1.Answer{Choice: factoryv1.Choice_CHOICE_PATH, Path: "big"})
		has(t, s.answered(choosing), "Do b.")
	})
	t.Run("workflow-steps: Pick the closest", func(t *testing.T) {
		s, _ := at(t, &factoryv1.Intersection{Doubt: factoryv1.Doubt_DOUBT_CLOSEST})
		has(t, s.call("choose_path", unsure(""), ""), "Choose the closest path")
		has(t, s.call("choose_path", unsure("small"), ""), "Do a.")
	})
	t.Run("workflow-steps: Always ask me", func(t *testing.T) {
		s, _ := at(t, &factoryv1.Intersection{Doubt: factoryv1.Doubt_DOUBT_ALWAYS_ASK})
		s.calls("choose_path", choose("small"), "")
		if why := s.asked(s.run).GetHesitation().GetWhy(); why != "It only changes a label" {
			t.Errorf("got the opinion %q", why)
		}
	})
	t.Run("workflow-steps: Several clues must agree", func(t *testing.T) {
		s, _ := at(t, &factoryv1.Intersection{Strict: true})
		c := choose("small")
		c["clues"] = []string{"One file"}
		s.calls("choose_path", c, "")
		if s.asked(s.run).GetHesitation() == nil {
			t.Error("the developer is not asked")
		}
	})
	t.Run("workflow-steps: Nothing fits", func(t *testing.T) {
		s, _ := at(t, &factoryv1.Intersection{Fallback: "big"})
		has(t, s.call("choose_path", map[string]any{
			"step": "which", "reason": "Neither", "nothing_fits": true, "sure": false,
		}, ""), "Do b.")
	})
}

func TestApproval(t *testing.T) {
	t.Parallel()
	at := func(t *testing.T, a *factoryv1.Approval) (*session, calling) {
		s, _ := on(t, flow("start > a, a > ok, ok.approved > b, ok.changes > a, b > end", approval("ok", a)))
		s.write("changed.txt", "")
		return s, s.calls("finish_step", finish("a"), "")
	}
	approve := func(ticked uint32) *factoryv1.Answer {
		return &factoryv1.Answer{Choice: factoryv1.Choice_CHOICE_APPROVE, Ticked: ticked}
	}
	t.Run("workflow-steps: Approved", func(t *testing.T) {
		s, waiting := at(t, &factoryv1.Approval{})
		s.mustAnswer(approve(0))
		has(t, s.answered(waiting), "Do b.")
	})
	t.Run("workflow-steps: Points to tick", func(t *testing.T) {
		s, _ := at(t, &factoryv1.Approval{Checklist: []string{"I tried it", "I read it"}})
		if err := s.answers(approve(1)); err == nil {
			t.Error("approved without every point")
		}
		s.isAt("ok")
		s.mustAnswer(approve(2))
		s.isAt("b")
	})
	t.Run("workflow-steps: Reason required", func(t *testing.T) {
		s, _ := at(t, &factoryv1.Approval{NeedsReason: true})
		if err := s.answers(
			&factoryv1.Answer{Text: " "},
		); err == nil ||
			!strings.Contains(err.Error(), "Say what has to change.") {
			t.Errorf("got %v; want a reason to be asked for", err)
		}
		s.isAt("ok")
	})
	t.Run("workflow-steps: Changes requested", func(t *testing.T) {
		s, waiting := at(t, &factoryv1.Approval{})
		s.mustAnswer(&factoryv1.Answer{Text: "Too long"})
		has(t, s.answered(waiting), "Do a.", "Too long")
	})
	t.Run("workflow-steps: What is shown", func(t *testing.T) {
		s, _ := at(t, &factoryv1.Approval{Shows: []factoryv1.Shown{factoryv1.Shown_SHOWN_SUMMARY}})
		if ask := s.asked(s.run).GetApproval(); ask.GetSummary() != "a is done" || len(ask.GetFiles()) != 0 {
			t.Errorf("got %v; want the summary only", ask)
		}
	})
	t.Run("the changed files and the link to a preview", func(t *testing.T) {
		s, _ := on(t, flow("start > a, a > ok, ok.approved > end, ok.changes > a", approval("ok", &factoryv1.Approval{
			Shows: []factoryv1.Shown{factoryv1.Shown_SHOWN_FILES, factoryv1.Shown_SHOWN_PREVIEW},
		})))
		s.write("changed.txt", "")
		s.calls("finish_step", map[string]any{"step": "a", "result": "See <http://localhost:3000/orders>."}, "")
		ask := s.asked(s.run).GetApproval()
		if !slices.Equal(ask.GetFiles(), []string{"changed.txt"}) ||
			ask.GetPreview() != "http://localhost:3000/orders" ||
			ask.GetSummary() != "" {
			t.Errorf("got %v", ask)
		}
	})
}

func TestChecks(t *testing.T) {
	t.Parallel()
	commands := func(all ...string) *factoryv1.Check {
		c := &factoryv1.Check{}
		for _, command := range all {
			c.Commands = append(c.GetCommands(), posix(command))
		}
		return c
	}
	at := func(t *testing.T, c *factoryv1.Check) (*session, string) {
		s, _ := on(t, flow("start > a, a > tests, tests.pass > good, tests.fail > a, good > end", check("tests", c)))
		mkdir(t, filepath.Join(s.Folder, "packages/api"))
		return s, s.answered(s.calls("finish_step", map[string]any{"step": "a", "result": "Every test passes"}, ""))
	}
	t.Run("workflow-steps: Passes", func(t *testing.T) {
		_, next := at(t, commands("true", "exit 0"))
		has(t, next, "Do good.")
	})
	t.Run("workflow-steps: Fails", func(t *testing.T) {
		_, next := at(t, commands("true", "exit 3"))
		has(t, next, "Do a.")
	})
	t.Run("workflow-steps: Claude says otherwise", func(t *testing.T) {
		_, next := at(t, commands("false"))
		has(t, next, "Do a.", "The check failed")
	})
	t.Run("workflow-steps: Folder of a command", func(t *testing.T) {
		c := commands("pwd > where")
		c.GetCommands()[0].Folder = "packages/api"
		s, _ := at(t, c)
		if !s.exists("packages/api/where") {
			t.Error("it did not run in packages/api")
		}
	})
	three := []string{"echo > one; exit 1", "test -e one && sleep 0.1 && echo > two", "test -e two && echo > three"}
	t.Run("workflow-steps: Stop at first failure", func(t *testing.T) {
		s, _ := at(t, commands(three...))
		if !s.exists("one") || s.exists("two") || s.exists("three") {
			t.Error("the others ran")
		}
	})
	t.Run("workflow-steps: One after another", func(t *testing.T) {
		c := commands(three...)
		c.Order = factoryv1.Order_ORDER_ALL
		s, _ := at(t, c)
		if !s.exists("two") || !s.exists("three") {
			t.Error("the others did not run in turn")
		}
	})
	t.Run("workflow-steps: All at once", func(t *testing.T) {
		// Each one waits for the two others.
		each := func(mine string) string {
			return "echo > " + mine + "; for i in $(seq 100); do [ -e x ] && [ -e y ] && [ -e z ] && exit 0; sleep 0.05; done; exit 1"
		}
		c := commands(each("x"), each("y"), each("z"))
		c.Order = factoryv1.Order_ORDER_TOGETHER
		_, next := at(t, c)
		has(t, next, "Do good.")
	})
	said := func(s *session) string {
		var all []string
		for _, v := range s.view(s.run).GetRun().GetVisits() {
			for _, e := range v.GetEntries() {
				all = append(all, e.GetText())
			}
		}
		return strings.Join(all, "\n")
	}
	t.Run("workflow-steps: May fail", func(t *testing.T) {
		c := commands("exit 1", "true")
		c.GetCommands()[0].MayFail, c.GetCommands()[0].Name = true, "Lint"
		s, next := at(t, c)
		has(t, next, "Do good.")
		has(t, said(s), "Lint: failed, which is allowed")
	})
	t.Run("workflow-steps: Too long", func(t *testing.T) {
		a, call := inside(t)
		// Two minutes last a fifth of a second.
		a.minute = 100 * time.Millisecond
		c := commands("sleep 30; echo > late")
		c.GetCommands()[0].Minutes = 2
		id := a.startNow(
			t,
			flow("start > tests, tests.pass > good, tests.fail > a, a > end, good > end", check("tests", c)),
		)
		started := time.Now()
		has(t, call("listen", nil), "Do a.", "stopped after 2 min")
		if took := time.Since(started); took > 10*time.Second {
			t.Errorf("it was stopped after %v", took)
		}
		a.mu.Lock()
		defer a.mu.Unlock()
		if action := a.find(id).GetVisits()[1].GetActions()[0]; action.GetOutcome() != factoryv1.Action_OUTCOME_FAILED {
			t.Errorf("got %v; want it to count as failed", action)
		}
	})
	t.Run("workflow-steps: Attempts left", func(t *testing.T) {
		s, _ := at(t, commands("false"))
		has(t, s.call("finish_step", finish("a"), ""), "Do a.")
		has(t, said(s), "Attempt 2 of 3 failed")
	})
	t.Run("workflow-steps: Ask me what to do", func(t *testing.T) {
		c := commands("echo broken; false")
		c.Attempts = 2
		s, _ := at(t, c)
		s.calls("finish_step", finish("a"), "")
		if stuck := s.asked(s.run).
			GetStuck(); stuck.GetAttempts() != 2 ||
			!strings.Contains(stuck.GetWhatFailed(), "broken") {
			t.Errorf("got %v; want what failed twice", stuck)
		}
	})
	t.Run("workflow-steps: Go on anyway", func(t *testing.T) {
		c := commands("false")
		c.Attempts, c.GoOnAnyway = 1, true
		s, next := at(t, c)
		has(t, next, "Do good.")
		has(t, said(s), "false: failed", "although it failed")
	})
	t.Run("workflow-steps: Only what failed", func(t *testing.T) {
		c := commands("echo fine", "echo broken; false")
		_, next := at(t, c)
		has(t, next, "broken")
		hasNot(t, next, "echo fine")
	})
	t.Run("workflow-steps: Full output", func(t *testing.T) {
		c := commands("echo fine", "echo broken; false")
		c.FullOutput = true
		_, next := at(t, c)
		has(t, next, "broken\n", "fine\n")
	})
}

func TestRunAnotherWorkflow(t *testing.T) {
	t.Parallel()
	start := func(t *testing.T, other *factoryv1.RunWorkflow) (*session, string) {
		s := begin(t, t.TempDir(), t.TempDir())
		other.WorkflowId = s.imports(flow("start > x, x > end"))
		s.starts(other.GetWorkflowId(), "Alone first, to accept its commands")
		s.call("listen", nil, "")
		next := s.calls("finish_step", finish("x"), "")
		s.becomes(s.run, "finished", func(v *factoryv1.WatchRunResponse) bool { return v.GetRun().GetEndedAt() != nil })
		s.starts(s.imports(flow("start > go, go > a, a > end", another("go", other))), request)
		return s, s.answered(next)
	}
	t.Run("workflow-steps: Wait for its result", func(t *testing.T) {
		s, first := start(t, &factoryv1.RunWorkflow{})
		has(t, first, "Do x.")
		s.isAt("go")
		has(t, s.call("finish_step", map[string]any{"step": "x", "result": "banana"}, ""), "Do a.", "banana")
	})
	t.Run("workflow-steps: Do not wait", func(t *testing.T) {
		s, first := start(t, &factoryv1.RunWorkflow{DoNotWait: true})
		has(t, first, "Do a.", "Another workflow runs on its own")
		s.isAt("a")
	})
	t.Run("workflow-steps: Own request", func(t *testing.T) {
		_, first := start(t, &factoryv1.RunWorkflow{Request: "Fix the bugs found by the review"})
		has(t, first, "Fix the bugs found by the review")
		hasNot(t, first, request)
	})
	t.Run("workflow-steps: Empty request", func(t *testing.T) {
		_, first := start(t, &factoryv1.RunWorkflow{})
		has(t, first, request)
	})
}

func TestOtherWorkflowThatCannotRun(t *testing.T) {
	t.Parallel()
	edit := func(s *session, id string, change *factoryv1.Edit) {
		s.t.Helper()
		if _, err := s.files.EditWorkflow(
			s.t.Context(), connect.NewRequest(&factoryv1.EditWorkflowRequest{Id: id, Edit: change}),
		); err != nil {
			s.t.Fatal(err)
		}
	}
	remove := func(s *session, id string) {
		s.t.Helper()
		if _, err := s.files.DeleteWorkflow(
			s.t.Context(), connect.NewRequest(&factoryv1.DeleteWorkflowRequest{Id: id}),
		); err != nil {
			s.t.Fatal(err)
		}
	}
	// stuck starts a run, breaks the workflow that its second step starts, then gets there.
	stuck := func(t *testing.T, broken func(s *session, inner string)) (*session, string, calling) {
		s := begin(t, t.TempDir(), t.TempDir())
		last := s.imports(flow("start > z, z > end"))
		inner := s.imports(flow("start > x, x > end", another("x", &factoryv1.RunWorkflow{WorkflowId: last})))
		s.follows(flow("start > a, a > go, go > b, b > end", another("go", &factoryv1.RunWorkflow{WorkflowId: inner})))
		broken(s, inner)
		return s, inner, s.calls("finish_step", finish("a"), "")
	}
	for name, c := range map[string]struct {
		broken func(s *session, inner string)
		why    string
	}{
		"deleted": {remove, "It no longer exists."},
		"not complete": {func(s *session, inner string) {
			edit(s, inner, &factoryv1.Edit{Change: &factoryv1.Edit_Remove{Remove: &factoryv1.Steps{Ids: []string{"end"}}}})
		}, "It is not complete: "},
		"with commands to accept": {func(s *session, inner string) {
			unknown := s.imports(flow("start > c, c.pass > end, c.fail > end", check("c", &factoryv1.Check{
				Commands: []*factoryv1.Command{{Run: "echo > ran"}},
			})))
			edit(s, inner, &factoryv1.Edit{Change: &factoryv1.Edit_SetStep{
				SetStep: another("x", &factoryv1.RunWorkflow{WorkflowId: unknown}),
			}})
		}, "It has commands that you have not accepted yet"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			s, _, next := stuck(t, c.broken)
			got := s.asked(s.run).GetStuck()
			if got.GetTitle() != "This workflow cannot run" {
				t.Errorf("got the title %q; want that the workflow cannot run", got.GetTitle())
			}
			has(t, got.GetWhatFailed(), c.why)
			s.isAt("go")
			s.waits(next)
			if s.exists("ran") {
				t.Error("a command that was not accepted ran")
			}
			s.mustAnswer(&factoryv1.Answer{Choice: factoryv1.Choice_CHOICE_GO_ON})
			has(t, s.answered(next), "Do b.")
		})
	}
	t.Run("tried again once repaired", func(t *testing.T) {
		t.Parallel()
		s, inner, next := stuck(t, remove)
		s.asked(s.run)
		if _, err := s.files.RestoreWorkflow(
			t.Context(), connect.NewRequest(&factoryv1.RestoreWorkflowRequest{Id: inner}),
		); err != nil {
			t.Fatal(err)
		}
		s.mustAnswer(&factoryv1.Answer{Text: "Try again"})
		has(t, s.answered(next), "Do z.")
	})
	t.Run("its run deleted, which ends it", func(t *testing.T) {
		t.Parallel()
		s, _, next := stuck(t, func(*session, string) {})
		has(t, s.answered(next), "Do z.")
		visits := s.view(s.run).GetRun().GetVisits()
		if _, err := s.runs.DeleteRun(t.Context(), connect.NewRequest(&factoryv1.DeleteRunRequest{
			Id: visits[len(visits)-1].GetChild(),
		})); err != nil {
			t.Fatal(err)
		}
		s.isAt("b")
	})
}

func TestAlone(t *testing.T) {
	t.Parallel()
	t.Run("path-following: Side by side", func(t *testing.T) {
		only := func(path string) func(*factoryv1.ClaudeStep) {
			return func(c *factoryv1.ClaudeStep) {
				c.Files, c.Paths = factoryv1.FileRule_FILE_RULE_SOME, []string{path}
			}
		}
		s := begin(t, t.TempDir(), t.TempDir())
		other := &factoryv1.RunWorkflow{
			DoNotWait:  true,
			WorkflowId: s.imports(flow("start > x, x > y, y > end", claude("x", only("other/")))),
		}
		path := flow("start > go, go > a, a > b, b > end", another("go", other), claude("a", only("mine/")))
		handed := s.follows(path)
		has(t, s.call("current_step", key(t, handed), "agent"), "Do x.")
		has(t, s.write("mine/a.txt", "agent").Refused, "You may change: other/")
		has(t, s.write("other/a.txt", "").Refused, "You may change: mine/")
		if s.write("mine/a.txt", "").Refused != "" || s.write("other/a.txt", "agent").Refused != "" {
			t.Error("an agent cannot do the step of its own run")
		}
		has(t, s.call("finish_step", finish("x"), "agent"), "Do y.")
		has(t, s.call("finish_step", finish("a"), ""), "Do b.")
	})
}

func TestRunKeepsItsCopy(t *testing.T) {
	t.Parallel()
	t.Run("workflow-library: Workflow changed during a run", func(t *testing.T) {
		a, call := inside(t)
		w := flow("start > a, a > b, b > end")
		id := a.startNow(t, w)
		call("listen", nil)
		if err := a.library.Edit(a.find(id).GetWorkflow().GetId(), func(w *factoryv1.Workflow) error {
			w.Steps = slices.DeleteFunc(w.GetSteps(), func(s *factoryv1.Step) bool { return s.GetId() == "b" })
			w.Links = nil
			return nil
		}); err != nil {
			t.Fatal(err)
		}
		has(t, call("finish_step", finish("a")), "Do b.")
	})
	t.Run("workflow-library: Workflow deleted during a run", func(t *testing.T) {
		s, _ := on(t, flow("start > a, a > b, b > end"))
		if _, err := s.files.DeleteWorkflow(
			t.Context(),
			connect.NewRequest(&factoryv1.DeleteWorkflowRequest{Id: s.flow}),
		); err != nil {
			t.Fatal(err)
		}
		has(t, s.call("finish_step", finish("a"), ""), "Do b.")
		s.calls("finish_step", finish("b"), "")
		s.becomes(s.run, "finished", func(v *factoryv1.WatchRunResponse) bool {
			return v.GetState() == factoryv1.RunState_RUN_STATE_FINISHED
		})
	})
}

func TestCommandsToAccept(t *testing.T) {
	t.Parallel()
	path := func() *factoryv1.Workflow {
		return flow("start > a, a > tests, tests.pass > end, tests.fail > a", check("tests", &factoryv1.Check{
			Commands: []*factoryv1.Command{{Run: "echo > ran"}},
		}))
	}
	start := func(s *session, id string, accepted ...string) *factoryv1.StartRunResponse {
		s.t.Helper()
		res, err := s.runs.StartRun(s.t.Context(), connect.NewRequest(&factoryv1.StartRunRequest{
			Workflow: id, Request: request, Accepted: accepted,
		}))
		if err != nil {
			s.t.Fatal(err)
		}
		return res.Msg
	}
	t.Run("workflow-steps: First run", func(t *testing.T) {
		s := begin(t, t.TempDir(), t.TempDir())
		inner := s.imports(path())
		outer := flow("start > go, go > a, a > end", another("go", &factoryv1.RunWorkflow{WorkflowId: inner}),
			claude("a", func(c *factoryv1.ClaudeStep) { c.AllowedCommands = []string{"echo outer"} }))
		res := start(s, s.imports(outer))
		if res.GetId() != "" || !slices.Equal(res.GetToAccept(), []string{"echo outer", "echo > ran"}) {
			t.Errorf("got %v; want both commands to accept", res)
		}
		if s.exists("ran") {
			t.Error("a command ran")
		}
	})
	t.Run("workflow-steps: Refused", func(t *testing.T) {
		s := begin(t, t.TempDir(), t.TempDir())
		start(s, s.imports(path()))
		// Refusing is not sending anything back.
		if runs := s.now().GetRuns(); len(runs) != 0 {
			t.Errorf("got the runs %v; want none", runs)
		}
	})
	t.Run("workflow-steps: Accepted", func(t *testing.T) {
		home, folder := t.TempDir(), t.TempDir()
		s := begin(t, home, folder)
		id := s.imports(path())
		if start(s, id, start(s, id).GetToAccept()...).GetId() == "" {
			t.Fatal("not started once accepted")
		}
		if start(begin(t, home, folder), id).GetId() == "" {
			t.Error("the commands are shown again")
		}
	})
	t.Run("workflow-steps: No command to accept", func(t *testing.T) {
		s := begin(t, t.TempDir(), t.TempDir())
		if start(s, s.imports(flow("start > a, a > end"))).GetId() == "" {
			t.Error("not started at once")
		}
	})
	edited := func(t *testing.T, edit func(*app, string, func(*factoryv1.Workflow) error) error) []string {
		a, _ := inside(t)
		id, err := a.library.Create()
		if err != nil {
			t.Fatal(err)
		}
		if err := edit(a, id, func(w *factoryv1.Workflow) error {
			w.Steps, w.Links = path().GetSteps(), path().GetLinks()
			return nil
		}); err != nil {
			t.Fatal(err)
		}
		res, err := runHandler{a}.StartRun(t.Context(), connect.NewRequest(&factoryv1.StartRunRequest{
			Workflow: id, Request: request,
		}))
		if err != nil {
			t.Fatal(err)
		}
		if (res.Msg.GetId() == "") != (len(res.Msg.GetToAccept()) > 0) {
			t.Errorf("got %v; want a run or commands to accept", res.Msg)
		}
		return res.Msg.GetToAccept()
	}
	t.Run("workflow-steps: Command added by Claude", func(t *testing.T) {
		if got := edited(t, func(a *app, id string, change func(*factoryv1.Workflow) error) error {
			_, err := a.library.EditForClaude(id, change)
			return err
		}); !slices.Equal(got, []string{"echo > ran"}) {
			t.Errorf("got %q to accept; want the command that Claude added", got)
		}
	})
	t.Run("workflow-steps: Written by the developer", func(t *testing.T) {
		if got := edited(t, func(a *app, id string, change func(*factoryv1.Workflow) error) error {
			return a.library.Edit(id, change)
		}); len(got) != 0 {
			t.Errorf("got %q to accept; want nothing", got)
		}
	})
}
