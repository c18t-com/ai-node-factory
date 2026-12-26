package main

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"connectrpc.com/connect"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
)

const (
	allow   = factoryv1.Choice_CHOICE_ALLOW
	always  = factoryv1.Choice_CHOICE_ALWAYS_ALLOW
	refuse  = factoryv1.Choice_CHOICE_REFUSE
	pick    = factoryv1.Choice_CHOICE_PATH
	approve = factoryv1.Choice_CHOICE_APPROVE
	goOn    = factoryv1.Choice_CHOICE_GO_ON
	endRun  = factoryv1.Choice_CHOICE_END
)

func TestQuestions(t *testing.T) {
	t.Parallel()
	question := map[string]any{"question": "Who may use it?", "answers": []string{"Everyone", "Customers"}}
	path := flow("start > a, a > b, b > end")
	t.Run("developer-requests: Page closed meanwhile", func(t *testing.T) {
		s, _ := on(t, path)
		asking := s.calls("ask", question, "")
		first := s.asked(s.run)
		// Each look is a page opened, then closed.
		if again := s.asked(s.run); again.GetId() != first.GetId() {
			t.Errorf("got another request: %v", again)
		}
		s.mustAnswer(&factoryv1.Answer{Text: "Everyone"})
		has(t, s.answered(asking), "Everyone")
	})
	t.Run("developer-requests: One request at a time", func(t *testing.T) {
		s, _ := on(t, path)
		one := s.calls("ask", question, "")
		s.asked(s.run)
		two := s.calls("ask", map[string]any{"question": "Which colour?"}, "helper")
		s.becomes(
			s.run,
			"asked twice",
			func(v *factoryv1.WatchRunResponse) bool { return len(v.GetRun().GetAsks()) == 2 },
		)
		s.mustAnswer(&factoryv1.Answer{Text: "Everyone"})
		has(t, s.answered(one), "Everyone")
		if ask := s.asked(s.run).GetQuestion(); ask.GetText() != "Which colour?" {
			t.Errorf("got %v; want the second question", ask)
		}
		s.waits(two)
		s.mustAnswer(&factoryv1.Answer{Text: "Blue"})
		has(t, s.answered(two), "Blue")
	})
	t.Run("developer-requests: Own words", func(t *testing.T) {
		s, _ := on(t, path)
		asking := s.calls("ask", question, "")
		words := "  Les clients « fidèles »,\n\tet leurs invités.  "
		s.mustAnswer(&factoryv1.Answer{Text: words})
		has(t, s.answered(asking), words)
	})
	t.Run("developer-requests: Double click", func(t *testing.T) {
		s, _ := on(
			t,
			flow("start > a, a > ok, ok.approved > b, ok.changes > a, b > end", approval("ok", &factoryv1.Approval{})),
		)
		s.calls("finish_step", finish("a"), "")
		answer := &factoryv1.Answer{Ask: s.asked(s.run).GetId(), Choice: approve}
		s.mustAnswer(answer)
		if err := s.answers(answer); connect.CodeOf(err) != connect.CodeAlreadyExists {
			t.Errorf("got %v; want the second answer to be left aside", err)
		}
		s.isAt("b")
		if visits := s.view(s.run).GetRun().GetVisits(); len(visits) != 4 {
			t.Errorf("the run went through %v", visits)
		}
	})
}

func TestCommandRequests(t *testing.T) {
	t.Parallel()
	const install, more = "echo install", "echo install left-pad"
	// The run comes to the step a, then b, then a again.
	path := flow("start > a, a > b, b > a")
	asks := func(s *session, command string) calling {
		s.t.Helper()
		if s.bash(command, "").Refused == "" {
			s.t.Fatalf("%s ran without being accepted", command)
		}
		return s.calls("ask_to_run", map[string]any{"command": command, "why": "The tests need it"}, "")
	}
	answer := func(t *testing.T, a *factoryv1.Answer) (*session, string) {
		s, _ := on(t, path)
		asking := asks(s, install)
		if ask := s.asked(s.run).GetCommand(); ask.GetCommand() != install || ask.GetWhy() != "The tests need it" {
			t.Errorf("the developer reads %v", ask)
		}
		s.mustAnswer(a)
		return s, s.answered(asking)
	}
	runs := func(s *session, command string) {
		s.t.Helper()
		if did := s.bash(command, ""); did.Refused != "" || did.Asks {
			s.t.Errorf("got %+v; want %s to run", did, command)
		}
	}
	t.Run("developer-requests: Allow once", func(t *testing.T) {
		s, _ := answer(t, &factoryv1.Answer{Choice: allow})
		runs(s, install)
		asks(s, install)
		s.asked(s.run)
	})
	t.Run("developer-requests: Always allow", func(t *testing.T) {
		s, _ := answer(t, &factoryv1.Answer{Choice: always})
		runs(s, install)
		runs(s, install)
	})
	t.Run("developer-requests: Slightly different command", func(t *testing.T) {
		s, _ := answer(t, &factoryv1.Answer{Choice: always})
		runs(s, install)
		asks(s, more)
		if got := s.asked(s.run).GetCommand().GetCommand(); got != more {
			t.Errorf("the developer is asked about %q", got)
		}
	})
	t.Run("developer-requests: Limited to the step and the run", func(t *testing.T) {
		s, _ := answer(t, &factoryv1.Answer{Choice: always})
		before, err := s.files.ExportWorkflow(
			t.Context(),
			connect.NewRequest(&factoryv1.ExportWorkflowRequest{Id: s.flow}),
		)
		if err != nil {
			t.Fatal(err)
		}
		s.call("finish_step", finish("a"), "")
		if s.bash(install, "").Refused == "" {
			t.Error("it ran in another step")
		}
		first := s.run
		s.pause(first)
		s.starts(s.flow, "Another run")
		if err := s.resume(s.run); err != nil {
			t.Fatal(err)
		}
		has(t, s.call("listen", nil, ""), "Another run")
		if s.bash(install, "").Refused == "" {
			t.Error("it ran in another run")
		}
		after, err := s.files.ExportWorkflow(
			t.Context(),
			connect.NewRequest(&factoryv1.ExportWorkflowRequest{Id: s.flow}),
		)
		if err != nil {
			t.Fatal(err)
		}
		if string(before.Msg.GetFile()) != string(after.Msg.GetFile()) {
			t.Error("the workflow changed")
		}
	})
	t.Run("developer-requests: Refuse", func(t *testing.T) {
		s, said := answer(t, &factoryv1.Answer{Choice: refuse})
		has(t, said, "refuses this command")
		if s.bash(install, "").Refused == "" {
			t.Error("it ran")
		}
	})
	t.Run("developer-requests: Something else instead", func(t *testing.T) {
		s, said := answer(t, &factoryv1.Answer{Text: "Use the copy in vendor"})
		has(t, said, "Use the copy in vendor")
		if s.bash(install, "").Refused == "" {
			t.Error("it ran")
		}
	})
	t.Run("developer-requests: Forbidden by the settings", func(t *testing.T) {
		s, _ := answer(t, &factoryv1.Answer{Choice: allow})
		s.Forbidden = []string{install}
		if did := s.bash(install, ""); did.Refused == "" || did.Output != "" {
			t.Errorf("got %+v; want it not to run", did)
		}
	})
}

func TestHesitations(t *testing.T) {
	t.Parallel()
	path := flow("start > which, which.small > a, which.big > b, a > end, b > end",
		intersection("which", &factoryv1.Intersection{}))
	hesitates := func(t *testing.T) (*session, calling) {
		s, _ := on(t, path)
		return s, s.calls("choose_path", map[string]any{
			"step": "which", "path": "small", "reason": "It could be both", "sure": false,
		}, "")
	}
	t.Run("developer-requests: Path picked", func(t *testing.T) {
		s, waiting := hesitates(t)
		ask := s.asked(s.run).GetHesitation()
		if ask.GetWhy() != "It could be both" || ask.GetPaths()[1].GetCondition() != "It is a big change" {
			t.Errorf("the developer reads %v", ask)
		}
		s.mustAnswer(&factoryv1.Answer{Choice: pick, Path: "big"})
		has(t, s.answered(waiting), "Do b.")
	})
	t.Run("developer-requests: Explained", func(t *testing.T) {
		s, waiting := hesitates(t)
		s.mustAnswer(&factoryv1.Answer{Text: "Three screens change"})
		has(t, s.answered(waiting), "Three screens change", "choose_path")
		s.isAt("which")
	})
	t.Run("developer-requests: Another path", func(t *testing.T) {
		s, _ := on(t, path)
		s.call("choose_path", choose("small"), "")
		choice := s.view(s.run).GetRun().GetVisits()[1].GetId()
		if _, err := s.runs.ReconsiderRun(t.Context(), connect.NewRequest(&factoryv1.ReconsiderRunRequest{
			Id: s.run, Visit: choice,
		})); err != nil {
			t.Fatal(err)
		}
		has(t, s.write("any.txt", "").Refused, "waits")
		listening := s.calls("listen", nil, "")
		s.mustAnswer(&factoryv1.Answer{Choice: pick, Path: "big"})
		has(t, s.answered(listening), "Do b.")
	})
}

func TestApprovalRequests(t *testing.T) {
	t.Parallel()
	waits := func(t *testing.T) (*session, calling) {
		s, _ := on(
			t,
			flow("start > a, a > ok, ok.approved > b, ok.changes > a, b > end", approval("ok", &factoryv1.Approval{})),
		)
		return s, s.calls("finish_step", finish("a"), "")
	}
	t.Run("developer-requests: Approve", func(t *testing.T) {
		s, waiting := waits(t)
		s.mustAnswer(&factoryv1.Answer{Choice: approve})
		has(t, s.answered(waiting), "Do b.")
	})
	t.Run("developer-requests: Message to an approval", func(t *testing.T) {
		s, waiting := waits(t)
		s.asked(s.run)
		s.tells("looks good")
		has(t, s.answered(waiting), "Do a.", "asks for changes: looks good")
	})
}

func (s *session) tells(text string) {
	s.t.Helper()
	if _, err := s.runs.TellRun(
		s.t.Context(),
		connect.NewRequest(&factoryv1.TellRunRequest{Id: s.run, Text: text}),
	); err != nil {
		s.t.Fatal(err)
	}
}

func TestStuck(t *testing.T) {
	t.Parallel()
	stuck := func(t *testing.T) (*session, calling) {
		s, _ := on(
			t,
			flow("start > a, a > tests, tests.pass > good, tests.fail > a, good > end", check("tests", &factoryv1.Check{
				Attempts: 2, Commands: []*factoryv1.Command{posix("echo broken; false")},
			})),
		)
		s.call("finish_step", finish("a"), "")
		waiting := s.calls("finish_step", finish("a"), "")
		s.asked(s.run)
		return s, waiting
	}
	t.Run("developer-requests: Try again with advice", func(t *testing.T) {
		s, waiting := stuck(t)
		s.mustAnswer(&factoryv1.Answer{Text: "Look at the dates"})
		has(t, s.answered(waiting), "Do a.", "Look at the dates", "broken")
		// From zero: one failure does not ask again.
		has(t, s.call("finish_step", finish("a"), ""), "Do a.")
	})
	t.Run("developer-requests: Go on although it failed", func(t *testing.T) {
		s, waiting := stuck(t)
		s.mustAnswer(&factoryv1.Answer{Choice: goOn})
		has(t, s.answered(waiting), "Do good.")
		var failed bool
		for _, v := range s.view(s.run).GetRun().GetVisits() {
			for _, e := range v.GetEntries() {
				failed = failed || strings.Contains(e.GetText(), "although it failed")
			}
		}
		if !failed {
			t.Error("the failure is not visible")
		}
	})
	t.Run("developer-requests: End the stuck run", func(t *testing.T) {
		s, _ := stuck(t)
		s.mustAnswer(&factoryv1.Answer{Choice: endRun})
		if state := s.view(s.run).GetState(); state != factoryv1.RunState_RUN_STATE_STOPPED {
			t.Errorf("got %v; want a run stopped by the developer", state)
		}
	})
}

func TestRevisions(t *testing.T) {
	t.Parallel()
	path := func() *factoryv1.Workflow {
		return flow("start > a, a > b, b > end", claude("a", func(c *factoryv1.ClaudeStep) { c.Document = "plan.md" }))
	}
	revise := func(s *session) error {
		_, err := s.runs.ReviseDocument(s.t.Context(), connect.NewRequest(&factoryv1.ReviseDocumentRequest{
			Id: s.run, Path: "plan.md", Text: "Shorter",
		}))
		return err
	}
	versions := func(s *session) int { return len(s.view(s.run).GetRun().GetDocuments()[0].GetVersions()) }
	t.Run("run-view: Step in progress", func(t *testing.T) {
		s, _ := on(t, path())
		s.write("plan.md", "")
		if err := revise(s); err != nil {
			t.Fatal(err)
		}
		if did := s.write("other.md", ""); !strings.Contains(did.Context, "plan.md: Shorter") {
			t.Errorf("Claude receives %q", did.Context)
		}
		s.do("Write", map[string]any{"file_path": s.Folder + "/plan.md", "content": "two\n"}, "")
		if got := versions(s); got != 2 {
			t.Errorf("there are %d versions; want 2", got)
		}
	})
	t.Run("run-view: Step already done", func(t *testing.T) {
		s, _ := on(t, path())
		s.write("plan.md", "")
		s.call("finish_step", finish("a"), "")
		if err := revise(s); err != nil {
			t.Fatal(err)
		}
		text := s.call("current_step", nil, "")
		has(t, text, "plan.md", "Shorter")
		has(t, s.write("other.md", "").Refused, "Only the file plan.md")
		s.do("Write", map[string]any{"file_path": s.Folder + "/plan.md", "content": "two\n"}, "")
		if got := versions(s); got != 2 {
			t.Errorf("there are %d versions; want 2", got)
		}
		id := s.view(s.run).GetRun().GetRevision().GetId()
		has(t, s.call("finish_step", map[string]any{"step": id, "result": "Shorter now"}, ""), "Do b.")
		s.isAt("b")
	})
	t.Run("run-view: Run finished", func(t *testing.T) {
		s, _ := on(t, path())
		s.write("plan.md", "")
		s.call("finish_step", finish("a"), "")
		s.calls("finish_step", finish("b"), "")
		s.becomes(s.run, "finished", func(v *factoryv1.WatchRunResponse) bool { return v.GetRun().GetEndedAt() != nil })
		if err := revise(s); err == nil {
			t.Error("a finished run accepts a change")
		}
	})
}

func TestShownFiles(t *testing.T) {
	t.Parallel()
	path := flow("start > a, a > b, b > end")
	shows := func(s *session, file string) string {
		return s.call("show_file", map[string]any{"path": file}, "")
	}
	documents := func(s *session) []*factoryv1.Document { return s.view(s.run).GetRun().GetDocuments() }
	t.Run("run-view: Shown file changed", func(t *testing.T) {
		s, _ := on(t, path)
		s.write("report.md", "")
		has(t, shows(s, "report.md"), "in the page")
		s.call("finish_step", finish("a"), "")
		s.do("Write", map[string]any{"file_path": filepath.Join(s.Folder, "report.md"), "content": "one\ntwo\n"}, "")
		if d := documents(s); len(d) != 1 || d[0].GetStep() != "a" || len(d[0].GetVersions()) != 2 {
			t.Fatalf("got %v; want two versions of the file, at the step that showed it", d)
		}
		read, err := s.runs.ReadDocument(t.Context(), connect.NewRequest(&factoryv1.ReadDocumentRequest{
			Id: s.run, Path: "report.md", Version: 2,
		}))
		if err != nil {
			t.Fatal(err)
		}
		if lines := read.Msg.GetNewLines(); !slices.Equal(lines, []uint32{2}) {
			t.Errorf("the new lines are %v; want the second one", lines)
		}
	})
	t.Run("run-view: Change asked on a shown file", func(t *testing.T) {
		s, _ := on(t, path)
		s.write("report.md", "")
		shows(s, "report.md")
		if _, err := s.runs.ReviseDocument(t.Context(), connect.NewRequest(&factoryv1.ReviseDocumentRequest{
			Id: s.run, Path: "report.md", Text: "Shorter",
		})); err != nil {
			t.Fatal(err)
		}
		has(t, s.write("other.md", "").Context, "report.md: Shorter")
	})
	t.Run("run-view: Claude knows how to show a file", func(t *testing.T) {
		_, first := on(t, path)
		has(t, first, "call show_file")
	})
	t.Run("run-view: File outside the project", func(t *testing.T) {
		s, _ := on(t, path)
		secret := filepath.Join(t.TempDir(), "secret.md")
		if err := os.WriteFile(secret, []byte("secret"), 0o600); err != nil {
			t.Fatal(err)
		}
		outside := []string{secret, "../secret.md"}
		// Windows does not let everyone make links.
		if err := os.Symlink(secret, filepath.Join(s.Folder, "link.md")); err == nil {
			outside = append(outside, "link.md")
		}
		for _, file := range outside {
			has(t, shows(s, file), "Only a file of the project")
		}
		if d := documents(s); len(d) > 0 {
			t.Errorf("the page shows %v", d)
		}
	})
	t.Run("run-view: File missing or too large", func(t *testing.T) {
		s, _ := on(t, path)
		has(t, shows(s, "none.md"), "There is no file none.md")
		has(t, shows(s, "."), "There is no file")
		s.write("large.md", "")
		if err := os.Truncate(filepath.Join(s.Folder, "large.md"), 10<<20+1); err != nil {
			t.Fatal(err)
		}
		has(t, shows(s, "large.md"), "larger than 10 MB")
		if d := documents(s); len(d) > 0 {
			t.Errorf("the page shows %v", d)
		}
	})
}

func TestFreeMessages(t *testing.T) {
	t.Parallel()
	path := flow("start > a, a > b, b > end")
	t.Run("developer-requests: Sent during a step", func(t *testing.T) {
		s, _ := on(t, path)
		s.tells("Keep it short")
		sent := func() *factoryv1.Entry { return s.view(s.run).GetRun().GetVisits()[1].GetEntries()[0] }
		if e := sent(); e.GetText() != "Keep it short" || e.GetReceived() {
			t.Errorf("got %v; want it to be sent and not received", e)
		}
		if did := s.write("any.txt", ""); !strings.Contains(did.Context, "Keep it short") {
			t.Errorf("Claude receives %q with its action", did.Context)
		}
		if !sent().GetReceived() {
			t.Error("it is not shown as received")
		}
		s.isAt("a")
	})
	t.Run("developer-requests: Request and free message", func(t *testing.T) {
		s, _ := on(t, path)
		asking := s.calls("ask", map[string]any{"question": "Which one?"}, "")
		s.asked(s.run)
		s.tells("The first")
		has(t, s.answered(asking), "The developer answers: The first")
		if asks := s.view(s.run).GetRun().GetAsks(); len(asks) != 0 {
			t.Errorf("the request still waits: %v", asks)
		}
	})
}
