package main

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"connectrpc.com/connect"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
)

func (s *session) pause(id string) {
	s.t.Helper()
	if _, err := s.runs.PauseRun(s.t.Context(), connect.NewRequest(&factoryv1.PauseRunRequest{Id: id})); err != nil {
		s.t.Fatal(err)
	}
}

func (s *session) resume(id string) error {
	_, err := s.runs.ResumeRun(s.t.Context(), connect.NewRequest(&factoryv1.ResumeRunRequest{Id: id}))
	return err
}

func TestOneStepAtATime(t *testing.T) {
	t.Parallel()
	t.Run("path-following: Next steps unknown", func(t *testing.T) {
		s, first := on(t, flow("start > a, a > b, b > c, c > end"))
		has(t, first, "Step a", "Do a.")
		hasNot(t, first, "Step b", "Do b.", "Step c", "Do c.")
		second := s.call("finish_step", finish("a"), "")
		has(t, second, "Do b.")
		hasNot(t, second, "Step c", "Do c.")
	})
	t.Run("path-following: Asked too early", func(t *testing.T) {
		s, _ := on(t, flow("start > a, a > b, b > end"))
		has(t, s.call("current_step", nil, ""), "Do a.")
		s.isAt("a")
	})
	t.Run("path-following: Along the links", func(t *testing.T) {
		s, _ := on(t, flow("start > a, a > b, b > end"))
		has(t, s.call("finish_step", finish("a"), ""), "Do b.")
		s.isAt("b")
	})
	t.Run("path-following: Another step asked for", func(t *testing.T) {
		s, _ := on(t, flow("start > a, a > b, b > end"))
		has(t, s.call("finish_step", finish("b"), ""), "not the current step", "Do a.")
		s.isAt("a")
	})
}

func TestRefusals(t *testing.T) {
	t.Parallel()
	only := func(files factoryv1.FileRule, commands factoryv1.CommandRule, more ...string) *factoryv1.Workflow {
		return flow("start > a, a > end", claude("a", func(c *factoryv1.ClaudeStep) {
			c.Files, c.Commands, c.Paths = files, commands, []string{"src/"}
			c.AllowedCommands = more
		}))
	}
	t.Run("path-following: Outside the step", func(t *testing.T) {
		s, _ := on(t, only(factoryv1.FileRule_FILE_RULE_SOME, 0))
		has(t, s.write("other.txt", "").Refused, "may not be changed at this step")
		if s.exists("other.txt") {
			t.Error("the file was written")
		}
	})
	t.Run("path-following: Before the first step", func(t *testing.T) {
		s := begin(t, t.TempDir(), t.TempDir())
		s.starts(s.imports(only(0, 0)), request)
		has(t, s.write("src/a.txt", "").Refused, "current_step")
		if s.exists("src/a.txt") {
			t.Error("the file was written")
		}
	})
	t.Run("path-following: While waiting for the developer", func(t *testing.T) {
		s, _ := on(t, only(0, factoryv1.CommandRule_COMMAND_RULE_RUN))
		s.calls("ask", map[string]any{"question": "Which one?"}, "")
		s.asked(s.run)
		has(t, s.write("src/a.txt", "").Refused, "waits")
		has(t, s.bash("echo > b", "").Refused, "waits")
		if s.exists("src/a.txt") || s.exists("b") {
			t.Error("something was written")
		}
	})
	t.Run("path-following: Reading stays free", func(t *testing.T) {
		s, _ := on(
			t,
			flow("start > a, a > ok, ok.approved > end, ok.changes > a", approval("ok", &factoryv1.Approval{}),
				claude("a", func(c *factoryv1.ClaudeStep) { c.Files = factoryv1.FileRule_FILE_RULE_NONE })),
		)
		reads := func() {
			t.Helper()
			for _, tool := range []string{"Read", "Grep", "Glob"} {
				if did := s.do(tool, map[string]any{"file_path": filepath.Join(s.Folder, "a")}, ""); did.Refused != "" {
					t.Errorf("%s is refused: %s", tool, did.Refused)
				}
			}
		}
		reads()
		s.calls("finish_step", finish("a"), "")
		s.asked(s.run)
		reads()
	})
	t.Run("path-following: Control not answering", func(t *testing.T) {
		s, _ := on(t, only(0, 0))
		mark := markerPath(s.home, s.Session)
		content, err := os.ReadFile(mark)
		if err != nil {
			t.Fatal(err)
		}
		if err := s.Close(); err != nil {
			t.Fatal(err)
		}
		// As when the server is killed: nothing cleans up behind it.
		for _, left := range [][]byte{content, []byte("not json")} {
			if err := os.WriteFile(mark, left, 0o600); err != nil {
				t.Fatal(err)
			}
			has(t, s.write("src/a.txt", "").Refused, "does not answer")
			if s.exists("src/a.txt") {
				t.Error("the file was written")
			}
		}
	})
	t.Run("path-following: Limited files", func(t *testing.T) {
		s, _ := on(t, only(factoryv1.FileRule_FILE_RULE_SOME, factoryv1.CommandRule_COMMAND_RULE_RUN))
		command := "sed -i.bak s/a/b/ file"
		has(t, s.bash(command, "").Refused, "ask_to_run")
		s.calls("ask_to_run", map[string]any{"command": command, "why": "To rename it"}, "")
		if got := s.asked(s.run).GetCommand().GetCommand(); got != command {
			t.Errorf("the developer is asked about %q; want %q", got, command)
		}
	})
	t.Run("path-following: Always allowed with limited files", func(t *testing.T) {
		s, _ := on(t, only(factoryv1.FileRule_FILE_RULE_NONE, factoryv1.CommandRule_COMMAND_RULE_RUN, "echo test"))
		if did := s.bash("echo test", ""); did.Refused != "" || did.Asks || did.Output != "test\n" {
			t.Errorf("got %+v; want it to run without asking", did)
		}
	})
	t.Run("path-following: No run", func(t *testing.T) {
		s := begin(t, t.TempDir(), t.TempDir())
		listening := s.calls("listen", nil, "")
		if did := s.write("any.txt", ""); did.Refused != "" || !did.Asks || !s.exists("any.txt") {
			t.Errorf("got %+v; want the same as any session", did)
		}
		s.waits(listening)
	})
	t.Run("path-following: Skill never started", func(t *testing.T) {
		s := open(t, t.TempDir(), t.TempDir())
		if did := s.write("any.txt", ""); did.Refused != "" || !did.Asks || !s.exists("any.txt") {
			t.Errorf("got %+v; want the same as any session", did)
		}
		if opened := s.Opened(); len(opened) != 0 {
			t.Errorf("the browser opened %v", opened)
		}
	})
}

func TestStops(t *testing.T) {
	t.Parallel()
	path := flow("start > a, a > end")
	t.Run("path-following: Stops too early", func(t *testing.T) {
		s, _ := on(t, path)
		if said := s.hook(
			"Stop",
			nil,
		); said.Decision != "block" ||
			!strings.Contains(said.Reason, "go on with this step") {
			t.Errorf("got %+v; want Claude to go on", said)
		}
	})
	t.Run("path-following: Keeps stopping", func(t *testing.T) {
		s, _ := on(t, path)
		for range 4 {
			if said := s.hook("Stop", nil); said.Decision != "block" {
				t.Fatalf("got %+v; want Claude to go on", said)
			}
		}
		if said := s.hook("Stop", nil); said.Decision != "" {
			t.Errorf("got %+v; want Claude to stop", said)
		}
		v := s.view(s.run)
		visit := v.GetRun().GetVisits()[1]
		if v.GetState() != factoryv1.RunState_RUN_STATE_PAUSED ||
			visit.GetEntries()[0].GetText() != "Claude stopped on this step" {
			t.Errorf("got %v, %v; want a paused run that says why", v.GetState(), visit)
		}
	})
	t.Run("path-following: Stops while waiting", func(t *testing.T) {
		s, _ := on(t, path)
		s.calls("ask", map[string]any{"question": "Which one?"}, "")
		s.asked(s.run)
		if said := s.hook("Stop", nil); said.Decision != "" {
			t.Errorf("got %+v; want Claude to stop", said)
		}
	})
	t.Run("path-following: Interrupted", func(t *testing.T) {
		s, _ := on(t, path)
		s.hook("Interrupt", map[string]any{"source": "user"})
		if state := s.view(s.run).GetState(); state != factoryv1.RunState_RUN_STATE_PAUSED {
			t.Errorf("got %v; want a paused run", state)
		}
		if said := s.hook("Stop", nil); said.Decision != "" {
			t.Errorf("got %+v; want Claude to stop", said)
		}
	})
	t.Run("path-following: Message in the terminal", func(t *testing.T) {
		s, _ := on(t, flow("start > a, a > end", claude("a", func(c *factoryv1.ClaudeStep) {
			c.Files = factoryv1.FileRule_FILE_RULE_NONE
		})))
		s.hook("UserPromptSubmit", map[string]any{"prompt": "Write it anyway"})
		if state := s.view(s.run).GetState(); state != factoryv1.RunState_RUN_STATE_PAUSED {
			t.Errorf("got %v; want a paused run", state)
		}
		if did := s.write("any.txt", ""); did.Refused != "" || !s.exists("any.txt") {
			t.Errorf("got %+v; want the change to be made", did)
		}
	})
	t.Run("path-following: Paused from the page", func(t *testing.T) {
		s, _ := on(t, path)
		s.pause(s.run)
		has(t, s.write("any.txt", "").Refused, "paused")
		if s.exists("any.txt") {
			t.Error("the file was written")
		}
	})
	t.Run("path-following: Resumed", func(t *testing.T) {
		s, _ := on(t, flow("start > a, a > b, b > end"))
		s.call("finish_step", finish("a"), "")
		s.pause(s.run)
		listening := s.calls("listen", nil, "")
		s.waits(listening)
		if err := s.resume(s.run); err != nil {
			t.Fatal(err)
		}
		has(t, s.answered(listening), "Do b.")
	})
}

func TestAnswersAreNeverLost(t *testing.T) {
	t.Parallel()
	question := map[string]any{"question": "Which one?"}
	path := flow("start > a, a > b, b > end")
	t.Run("path-following: Link cut", func(t *testing.T) {
		s, _ := on(t, path)
		cut, cancel := context.WithCancel(t.Context())
		done := make(chan error, 1)
		go func() {
			_, err := s.Call(cut, "ask", question, "")
			done <- err
		}()
		s.asked(s.run)
		cancel()
		if err := <-done; err == nil {
			t.Error("the call was not cut")
		}
		s.mustAnswer(&factoryv1.Answer{Text: "banana"})
		has(t, s.call("listen", nil, ""), "banana")
	})
	t.Run("path-following: Received once", func(t *testing.T) {
		s, _ := on(
			t,
			flow("start > a, a > ok, ok.approved > b, ok.changes > a, b > end", approval("ok", &factoryv1.Approval{})),
		)
		s.calls("finish_step", finish("a"), "")
		s.mustAnswer(&factoryv1.Answer{Choice: factoryv1.Choice_CHOICE_APPROVE})
		for range 2 {
			has(t, s.call("listen", nil, ""), "Do b.")
			s.isAt("b")
		}
	})
	t.Run("an answer given to a call that was cut is given again until Claude has it", func(t *testing.T) {
		s, _ := on(t, path)
		asking := make(chan string, 1)
		go func() {
			text, _ := s.CallAsIs(t.Context(), "ask", question, "")
			asking <- text
		}()
		s.mustAnswer(&factoryv1.Answer{Text: "banana"})
		has(t, <-asking, "banana")
		has(t, s.call("listen", nil, ""), "banana")
		hasNot(t, s.call("listen", nil, ""), "banana")
	})
}

func TestOneRunAtATime(t *testing.T) {
	t.Parallel()
	path := flow("start > a, a > end")
	two := func(t *testing.T) (s *session, first, second string) {
		s, _ = on(t, path)
		first = s.run
		second = s.starts(s.flow, "Second")
		return s, first, second
	}
	t.Run("path-following: Second run started", func(t *testing.T) {
		s, _, second := two(t)
		if l := line(
			s.now(),
			second,
		); l.GetState() != factoryv1.RunState_RUN_STATE_QUEUED ||
			l.GetStatus() != "Waits for its turn" {
			t.Errorf("got %v; want it to wait for its turn", l)
		}
	})
	t.Run("path-following: Next in line", func(t *testing.T) {
		s, first, second := two(t)
		has(t, s.call("finish_step", finish("a"), ""), "Second")
		if state := s.view(first).GetState(); state != factoryv1.RunState_RUN_STATE_FINISHED {
			t.Errorf("got %v; want the first run to be finished", state)
		}
		if state := s.view(second).GetState(); state != factoryv1.RunState_RUN_STATE_WORKING {
			t.Errorf("got %v; want the second run to go on", state)
		}
	})
	t.Run("path-following: First one waits for the developer", func(t *testing.T) {
		s, _, second := two(t)
		asking := s.calls("ask", map[string]any{"question": "Which one?"}, "")
		s.asked(s.view(s.now().GetRuns()[0].GetId()).GetRun().GetId())
		s.waits(asking)
		if state := s.view(second).GetState(); state != factoryv1.RunState_RUN_STATE_QUEUED {
			t.Errorf("got %v; want the second run to wait", state)
		}
	})
	t.Run("path-following: Paused run", func(t *testing.T) {
		s, first, second := two(t)
		s.pause(first)
		if state := s.view(second).GetState(); state != factoryv1.RunState_RUN_STATE_QUEUED {
			t.Errorf("got %v; want the second run to wait for the developer", state)
		}
		if err := s.resume(second); err != nil {
			t.Fatal(err)
		}
		has(t, s.call("listen", nil, ""), "Second")
	})
}

func TestEndlessLoops(t *testing.T) {
	t.Parallel()
	// tenth goes on until the step is reached for the tenth time.
	tenth := func(t *testing.T, s *session) {
		t.Helper()
		for range 10 {
			before := len(s.view(s.run).GetRun().GetVisits())
			next := s.calls("finish_step", finish("a"), "")
			now := s.becomes(s.run, "on the step again", func(v *factoryv1.WatchRunResponse) bool {
				return len(v.GetRun().GetVisits()) > before
			}).GetRun()
			if len(now.GetAsks()) > 0 {
				// The start counts for one visit.
				if times := len(now.GetVisits()) - 1; times%10 != 0 {
					t.Fatalf("asked after %d times", times)
				}
				return
			}
			has(t, s.answered(next), "Do a.")
		}
		t.Fatal("never asked")
	}
	loops := func(t *testing.T) *session {
		s, _ := on(t, flow("start > a, a > a"))
		tenth(t, s)
		return s
	}
	t.Run("path-following: Tenth time", func(t *testing.T) {
		s := loops(t)
		if ask := s.asked(s.run); ask.GetLoop().GetTimes() != 10 {
			t.Errorf("got %v; want the developer to be asked about the tenth time", ask)
		}
		has(t, s.write("any.txt", "").Refused, "waits")
	})
	t.Run("path-following: Go on", func(t *testing.T) {
		s := loops(t)
		s.mustAnswer(&factoryv1.Answer{Choice: factoryv1.Choice_CHOICE_GO_ON})
		has(t, s.call("listen", nil, ""), "Do a.")
		tenth(t, s)
	})
	t.Run("path-following: End the run", func(t *testing.T) {
		s := loops(t)
		s.mustAnswer(&factoryv1.Answer{Choice: factoryv1.Choice_CHOICE_END})
		if state := s.view(s.run).GetState(); state != factoryv1.RunState_RUN_STATE_STOPPED {
			t.Errorf("got %v; want a run stopped by the developer", state)
		}
	})
}

func TestSideBySide(t *testing.T) {
	t.Parallel()
	t.Run("path-following: Side by side", func(t *testing.T) {
		s := begin(t, t.TempDir(), t.TempDir())
		limited := func(id, folder string) *factoryv1.Step {
			return claude(id, func(c *factoryv1.ClaudeStep) {
				c.Files, c.Paths = factoryv1.FileRule_FILE_RULE_SOME, []string{folder}
			})
		}
		other := flow("start > x, x > y, y > end", limited("x", "theirs/"))
		s.starts(s.imports(other), "Alone first, to accept its commands")
		s.call("listen", nil, "")
		s.call("finish_step", finish("x"), "")
		next := s.calls("finish_step", finish("y"), "")
		s.becomes(s.run, "finished", func(v *factoryv1.WatchRunResponse) bool { return v.GetRun().GetEndedAt() != nil })

		s.starts(s.imports(flow("start > go, go > a, a > b, b > end", limited("a", "ours/"),
			another("go", &factoryv1.RunWorkflow{WorkflowId: s.flow, DoNotWait: true}))), request)
		first := s.answered(next)
		has(t, first, "separate agent", "Do a.")
		has(t, s.call("current_step", key(t, first), "agent"), "Do x.")
		if did := s.write("ours/1", ""); did.Refused != "" {
			t.Errorf("the session: %s", did.Refused)
		}
		if did := s.write("theirs/1", "agent"); did.Refused != "" {
			t.Errorf("the agent: %s", did.Refused)
		}
		if s.write("theirs/2", "").Refused == "" || s.write("ours/2", "agent").Refused == "" {
			t.Error("each one can write what belongs to the other")
		}
		has(t, s.call("finish_step", finish("x"), "agent"), "Do y.")
		has(t, s.call("finish_step", finish("a"), ""), "Do b.")
		has(t, s.call("finish_step", finish("y"), "agent"), "Your work is done")
	})
}
