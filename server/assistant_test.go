package main

import (
	"errors"
	"maps"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/reflect/protoreflect"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/workflow"
)

const wish = "Je veux tester avant de finir, s'il te plaît"

// shows gives what the page has about a workflow.
func (s *session) shows(id string) *factoryv1.WatchWorkflowResponse {
	s.t.Helper()
	stream, err := s.files.WatchWorkflow(s.t.Context(), connect.NewRequest(&factoryv1.WatchWorkflowRequest{Id: id}))
	if err != nil {
		s.t.Fatal(err)
	}
	defer func() { _ = stream.Close() }()
	if !stream.Receive() {
		s.t.Fatal(stream.Err())
	}
	return stream.Msg()
}

func (s *session) says(id, text, step string) {
	s.t.Helper()
	if _, err := s.files.SendMessage(s.t.Context(), connect.NewRequest(&factoryv1.SendMessageRequest{
		Workflow: id, Text: text, Step: step,
	})); err != nil {
		s.t.Fatal(err)
	}
}

func (s *session) edits(id string, change *factoryv1.Edit) {
	s.t.Helper()
	if _, err := s.files.EditWorkflow(s.t.Context(), connect.NewRequest(&factoryv1.EditWorkflowRequest{
		Id: id, Edit: change,
	})); err != nil {
		s.t.Fatal(err)
	}
}

var asks = regexp.MustCompile(`change_workflow with message: (\w+)\.`)

func messageOf(t *testing.T, given string) string {
	t.Helper()
	found := asks.FindStringSubmatch(given)
	if found == nil {
		t.Fatalf("got %q; want a message to answer", given)
	}
	return found[1]
}

// wrote sends a message about a workflow, and gives the id under which Claude receives it.
func (s *session) wrote(id, text string) string {
	s.t.Helper()
	s.says(id, text, "")
	return messageOf(s.t, s.call("listen", nil, ""))
}

type change = map[string]any

func (s *session) changes(message string, more change) calling {
	s.t.Helper()
	input := change{"message": message, "answer": "Done."}
	maps.Copy(input, more)
	return s.calls("change_workflow", input, "")
}

// changed answers a message, and gives what the page shows then.
func (s *session) changed(id, message string, more change) *factoryv1.WatchWorkflowResponse {
	s.t.Helper()
	s.waits(s.changes(message, more))
	return s.shows(id)
}

func link(from, output, to string) change { return change{"from": from, "output": output, "to": to} }

func ends(w *factoryv1.Workflow) []string {
	var all []string
	for _, l := range w.GetLinks() {
		all = append(all, l.GetFrom()+"."+l.GetOutput()+" > "+l.GetTo())
	}
	slices.Sort(all)
	return all
}

func list(c *factoryv1.Conversation) []string {
	var all []string
	for _, x := range c.GetMessages()[len(c.GetMessages())-1].GetChanges() {
		all = append(all, strings.TrimPrefix(x.GetChanged().String(), "CHANGED_")+" "+x.GetName())
	}
	return all
}

func yourApproval(id string) change {
	return change{"id": id, "name": "Your approval", "approval": change{}}
}

func TestWorkflowFromAMessage(t *testing.T) {
	t.Parallel()
	fresh := func(t *testing.T) (*session, string) {
		s := begin(t, t.TempDir(), t.TempDir())
		res, err := s.files.CreateWorkflow(t.Context(), connect.NewRequest(&factoryv1.CreateWorkflowRequest{}))
		if err != nil {
			t.Fatal(err)
		}
		return s, res.Msg.GetId()
	}
	// opened gives a path of three steps, on which the developer worked.
	opened := func(t *testing.T) (*session, string) {
		s := begin(t, t.TempDir(), t.TempDir())
		id := s.imports(flow("start > a, a > b, b > end"))
		s.edits(id, &factoryv1.Edit{Change: &factoryv1.Edit_Tidy{Tidy: &factoryv1.Tidy{}}})
		return s, id
	}

	t.Run("workflow-assistant: Empty workflow", func(t *testing.T) {
		s, id := fresh(t)
		v := s.changed(id, s.wrote(id, "Build then test"), change{
			"name": "Build and test",
			"add": []change{
				{"id": "build", "name": "Build", "claude": change{"instructions": "Build it."}},
				{"id": "tests", "name": "Tests", "check": change{"commands": []change{{"run": "npm test"}}}},
				{"id": "over", "name": "Over", "end": change{}},
			},
			"remove": []string{"first", "end"},
			"links": []change{
				link("start", "out", "build"), link("build", "out", "tests"), link("tests", "pass", "over"),
				link("tests", "fail", "build"),
			},
		})
		want := []string{"build.out > tests", "start.out > build", "tests.fail > build", "tests.pass > over"}
		if got := ends(v.GetWorkflow()); !slices.Equal(got, want) {
			t.Errorf("got the links %q; want %q", got, want)
		}
		if len(v.GetProblems()) > 0 || v.GetWorkflow().GetName() != "Build and test" {
			t.Errorf("got %v; want a named workflow without a problem", v)
		}
		y := func(id string) float64 { return workflow.Step(v.GetWorkflow(), id).GetPosition().GetY() }
		if y("start") >= y("build") || y("build") >= y("tests") || y("tests") >= y("over") {
			t.Error("the steps are not one under the other")
		}
	})
	t.Run("workflow-assistant: Message received", func(t *testing.T) {
		s, id := opened(t)
		s.says(id, wish, "")
		has(t, s.call("listen", nil, ""), wish, `"instructions": "Do a."`)
	})
	t.Run("workflow-assistant: Step added to a workflow", func(t *testing.T) {
		s, id := opened(t)
		before := s.shows(id).GetWorkflow()
		now := s.changed(id, s.wrote(id, "Ask me first"), change{
			"add": []change{yourApproval("ok")},
			"links": []change{
				link("b", "out", "ok"), link("ok", "approved", "end"), link("ok", "changes", "b"),
			},
		}).GetWorkflow()
		want := []string{"a.out > b", "b.out > ok", "ok.approved > end", "ok.changes > b", "start.out > a"}
		if got := ends(now); !slices.Equal(got, want) {
			t.Errorf("got the links %q; want %q", got, want)
		}
		for _, old := range before.GetSteps() {
			same := proto.CloneOf(workflow.Step(now, old.GetId()))
			if old.GetId() == "end" {
				// It goes down to make room.
				same.Position = old.GetPosition()
			}
			if !proto.Equal(same, old) {
				t.Errorf("got %v; want %v", same, old)
			}
		}
		ok, end := workflow.Step(now, "ok").GetPosition().GetY(), workflow.Step(now, "end").GetPosition().GetY()
		if last := workflow.Step(now, "b").GetPosition().GetY(); last >= ok || ok >= end {
			t.Errorf("got the approval at %v; want it between %v and %v", ok, last, end)
		}
	})
	t.Run("workflow-assistant: Question about the workflow", func(t *testing.T) {
		s, id := opened(t)
		before := s.shows(id).GetWorkflow()
		v := s.changed(id, s.wrote(id, "Make it better"), change{"answer": "Better in what way?"})
		said := v.GetConversation().GetMessages()
		if len(said) != 2 || !said[1].GetAnswer() || said[1].GetText() != "Better in what way?" {
			t.Errorf("got %v; want the question", said)
		}
		if !proto.Equal(before, v.GetWorkflow()) || v.GetConversation().GetCanUndo() {
			t.Error("the workflow changed")
		}
	})

	good := yourApproval("ok")
	for name, c := range map[string]struct {
		change change
		told   []string
	}{
		"workflow-assistant: Link to nowhere": {
			change{"add": []change{good}, "links": []change{link("b", "out", "ghost")}}, []string{"b", "ghost"},
		},
		"workflow-assistant: Unknown setting": {
			change{"set": []change{{"id": "a", "claude": change{"colour": "red"}}}}, []string{"a", "colour"},
		},
		"workflow-assistant: Partly valid": {
			change{"add": []change{good, {"id": "x", "teapot": change{}}, yourApproval("y")}}, []string{"x", "teapot"},
		},
		"a kind that changes": {
			change{"set": []change{{"id": "a", "approval": change{}}}}, []string{"a", "kind"},
		},
		"instructions for every step": {
			change{"settings": change{"instructions": "Be brief"}}, []string{"they belong to a step"},
		},
		"an unknown choice": {
			change{"set": []change{{"id": "a", "claude": change{"model": "MODEL_PARROT"}}}}, []string{"a", "MODEL_PARROT"},
		},
		"an output that does not exist": {
			change{"links": []change{link("a", "pass", "end")}}, []string{"pass", "out"},
		},
		"a second start": {change{"add": []change{{"id": "s", "start": change{}}}}, []string{"s", "start"}},
		"no start left":  {change{"remove": []string{"start"}}, []string{"start"}},
		"a single path": {
			change{"add": []change{{"id": "i", "intersection": change{"paths": []change{{"id": "p"}}}}}}, []string{"i", "two paths"},
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			s, id := opened(t)
			before := s.shows(id).GetWorkflow()
			message := s.wrote(id, "Change it")
			has(t, s.answered(s.changes(message, c.change)), append(c.told, "Nothing was changed")...)
			if !proto.Equal(before, s.shows(id).GetWorkflow()) {
				t.Error("the workflow changed")
			}
			s.waits(s.changes(message, nil))
		})
	}

	t.Run("workflow-assistant: Edited meanwhile", func(t *testing.T) {
		s, id := opened(t)
		message := s.wrote(id, "Make a and b stricter")
		mine := proto.CloneOf(workflow.Step(s.shows(id).GetWorkflow(), "a"))
		mine.Name = "Mine"
		s.edits(id, &factoryv1.Edit{Change: &factoryv1.Edit_SetStep{SetStep: mine}})
		v := s.changed(id, message, change{"set": []change{{"id": "a", "name": "His"}, {"id": "b", "name": "Strict"}}})
		if got := workflow.Step(v.GetWorkflow(), "a").GetName(); got != "Mine" {
			t.Errorf("got the name %q; want the one of the developer", got)
		}
		if got := list(v.GetConversation()); !slices.Equal(got, []string{"UNSPECIFIED Mine", "SET Strict"}) {
			t.Errorf("got the changes %q; want a left as it was", got)
		}
	})
	t.Run("workflow-assistant: Other steps", func(t *testing.T) {
		s, id := opened(t)
		message := s.wrote(id, "Change a, and ask me before the end")
		s.edits(id, &factoryv1.Edit{Change: &factoryv1.Edit_Remove{Remove: &factoryv1.Steps{Ids: []string{"a"}}}})
		v := s.changed(id, message, change{
			"set": []change{{"id": "a", "name": "His"}}, "add": []change{yourApproval("ok")},
			"links": []change{link("b", "out", "ok"), link("ok", "approved", "end"), link("ok", "changes", "a")},
		})
		if got := ends(v.GetWorkflow()); !slices.Equal(got, []string{"b.out > ok", "ok.approved > end"}) {
			t.Errorf("got the links %q; want the approval, and nothing about a", got)
		}
		if got := list(v.GetConversation()); !slices.Equal(got, []string{"ADDED Your approval", "UNSPECIFIED Step a"}) {
			t.Errorf("got the changes %q", got)
		}
	})
	t.Run("workflow-assistant: Another workflow open", func(t *testing.T) {
		s, id := opened(t)
		message := s.wrote(id, "Rename it")
		other := s.imports(flow("start > a, a > end"))
		before := s.shows(other).GetWorkflow()
		if got := s.changed(id, message, change{"name": "New name"}).GetWorkflow().GetName(); got != "New name" {
			t.Errorf("got the name %q; want the change where it was asked", got)
		}
		if !proto.Equal(before, s.shows(other).GetWorkflow()) {
			t.Error("the workflow that is open changed")
		}
	})
	t.Run("workflow-assistant: Wish about every step", func(t *testing.T) {
		s, id := opened(t)
		// Undo lasts as long as a page shows the workflow.
		page, err := s.files.WatchWorkflow(t.Context(), connect.NewRequest(&factoryv1.WatchWorkflowRequest{Id: id}))
		if err != nil || !page.Receive() {
			t.Fatal(err, page.Err())
		}
		defer func() { _ = page.Close() }()
		sonnet := &factoryv1.ClaudeStep{Model: factoryv1.Model_MODEL_SONNET, AllowedCommands: []string{"echo all"}}
		s.edits(id, &factoryv1.Edit{Change: &factoryv1.Edit_SetSettings{SetSettings: sonnet}})
		v := s.changed(id, s.wrote(id, "Opus everywhere"), change{"settings": change{"model": "MODEL_OPUS"}})
		want := proto.CloneOf(sonnet)
		want.Model = factoryv1.Model_MODEL_OPUS
		if got := v.GetWorkflow().GetSettings(); !proto.Equal(got, want) {
			t.Errorf("got %v; want only the model changed", got)
		}
		if got := list(v.GetConversation()); !slices.Equal(got, []string{"SET Settings"}) {
			t.Errorf("got the changes %q", got)
		}
		if _, err := s.files.UndoEdit(t.Context(), connect.NewRequest(&factoryv1.UndoEditRequest{Id: id})); err != nil {
			t.Fatal(err)
		}
		if got := s.shows(id).GetWorkflow().GetSettings(); !proto.Equal(got, sonnet) {
			t.Errorf("got %v once undone; want %v", got, sonnet)
		}
	})
	t.Run("settings changed by the developer meanwhile stay", func(t *testing.T) {
		s, id := opened(t)
		message := s.wrote(id, "Opus everywhere")
		mine := &factoryv1.ClaudeStep{Model: factoryv1.Model_MODEL_HAIKU}
		s.edits(id, &factoryv1.Edit{Change: &factoryv1.Edit_SetSettings{SetSettings: mine}})
		v := s.changed(id, message, change{"settings": change{"model": "MODEL_OPUS"}})
		if got := v.GetWorkflow().GetSettings(); !proto.Equal(got, mine) {
			t.Errorf("got %v; want %v", got, mine)
		}
	})
	t.Run("only the settings written change, even to empty them", func(t *testing.T) {
		s := begin(t, t.TempDir(), t.TempDir())
		id := s.imports(flow("start > a, a > end", claude("a", func(c *factoryv1.ClaudeStep) {
			c.Conditions, c.FreshMemory, c.Document = []string{"it works"}, new(true), "plan.md"
		})))
		got := workflow.Step(s.changed(id, s.wrote(id, "Simpler"), change{
			"set": []change{{"id": "a", "claude": change{"conditions": []string{}, "freshMemory": false}}},
		}).GetWorkflow(), "a").GetClaude()
		if len(got.GetConditions()) > 0 || got.GetFreshMemory() || got.GetDocument() != "plan.md" ||
			got.GetInstructions() == "" {
			t.Errorf("got %v; want only the conditions and the memory emptied", got)
		}
	})
}

func TestWhileAnswering(t *testing.T) {
	t.Parallel()
	answering := func(t *testing.T) (*session, string, string) {
		s := begin(t, t.TempDir(), t.TempDir())
		id := s.imports(flow("start > a, a > end"))
		return s, id, s.wrote(id, wish)
	}
	t.Run("workflow-assistant: Project file", func(t *testing.T) {
		s, id, message := answering(t)
		if s.write("main.go", "").Refused == "" || s.exists("main.go") || s.write("main.go", "helper").Refused == "" {
			t.Error("a file of the project changed")
		}
		if did := s.do("Glob", change{"pattern": "**"}, ""); did.Refused != "" {
			t.Errorf("reading is refused: %s", did.Refused)
		}
		s.changed(id, message, nil)
		if did := s.write("main.go", ""); did.Refused != "" {
			t.Errorf("still refused after the answer: %s", did.Refused)
		}
	})
	t.Run("workflow-assistant: Another workflow or a run", func(t *testing.T) {
		s, id, _ := answering(t)
		for _, other := range []string{id, "another"} {
			file := filepath.Join(s.home, "workflows", other+".json")
			if s.do("Write", change{"file_path": file, "content": "{}"}, "").Refused == "" {
				t.Error("a workflow was written as a file")
			}
		}
		if s.bash("curl -X POST "+s.address, "").Refused == "" {
			t.Error("a command ran")
		}
		has(t, s.answered(s.changes("another", change{"name": "Taken"})), "nothing was changed")
		has(t, s.call("say", change{"text": "Go"}, ""), "No run is in progress")
		if len(s.now().GetRuns()) > 0 {
			t.Error("a run started")
		}
	})
	t.Run("workflow-assistant: Interrupted before the answer", func(t *testing.T) {
		s, id, message := answering(t)
		before := s.shows(id)
		if got := before.GetConversation().GetWaiting(); got != factoryv1.Waiting_WAITING_WORKING {
			t.Errorf("got %v; want Claude at work", got)
		}
		s.hook("Interrupt", nil)
		v := s.shows(id)
		if got := v.GetConversation().GetWaiting(); got != factoryv1.Waiting_WAITING_NOT_ANSWERED {
			t.Errorf("got %v; want a message to send again", got)
		}
		if !proto.Equal(before.GetWorkflow(), v.GetWorkflow()) {
			t.Error("the workflow changed")
		}
		has(t, s.answered(s.changes(message, change{"name": "Too late"})), "nothing was changed")
		if _, err := s.files.SendAgain(
			t.Context(),
			connect.NewRequest(&factoryv1.SendAgainRequest{Workflow: id}),
		); err != nil {
			t.Fatal(err)
		}
		given := s.call("listen", nil, "")
		has(t, given, wish)
		if said := s.changed(id, messageOf(t, given), nil).GetConversation().GetMessages(); len(said) != 2 {
			t.Errorf("got %v; want the message once, and its answer", said)
		}
	})
	t.Run("Claude is reminded once when it stops without answering", func(t *testing.T) {
		s, id, _ := answering(t)
		if said := s.hook("Stop", nil); said.Decision != "block" {
			t.Errorf("got %+v; want a reminder", said)
		}
		if said := s.hook("Stop", nil); said.Decision != "" {
			t.Errorf("got %+v; want Claude to stop", said)
		}
		if got := s.shows(id).GetConversation().GetWaiting(); got != factoryv1.Waiting_WAITING_NOT_ANSWERED {
			t.Errorf("got %v; want a message to send again", got)
		}
	})
	t.Run("one message at a time", func(t *testing.T) {
		s, id, _ := answering(t)
		_, err := s.files.SendMessage(
			t.Context(),
			connect.NewRequest(&factoryv1.SendMessageRequest{Workflow: id, Text: "And"}),
		)
		if refused, ok := errors.AsType[*connect.Error](err); !ok || refused.Code() != connect.CodeInvalidArgument {
			t.Errorf("got %v; want a refusal", err)
		}
	})
	t.Run("a workflow deleted meanwhile", func(t *testing.T) {
		s, id, message := answering(t)
		if _, err := s.files.DeleteWorkflow(
			t.Context(),
			connect.NewRequest(&factoryv1.DeleteWorkflowRequest{Id: id}),
		); err != nil {
			t.Fatal(err)
		}
		has(t, s.answered(s.changes(message, nil)), "deleted")
		s.waits(s.calls("listen", nil, ""))
	})
}

func TestConversation(t *testing.T) {
	t.Parallel()
	t.Run("workflow-assistant: Conversation continued", func(t *testing.T) {
		home := t.TempDir()
		s := begin(t, home, t.TempDir())
		id := s.imports(flow("start > a, a > end"))
		s.changed(id, s.wrote(id, wish), change{"answer": "I kept it as it is."})
		later := begin(t, home, t.TempDir())
		if said := later.shows(id).GetConversation().GetMessages(); len(said) != 2 || said[0].GetText() != wish {
			t.Errorf("got %v; want the earlier messages", said)
		}
		later.says(id, "make it shorter", "")
		has(t, later.call("listen", nil, ""), wish, "I kept it as it is.", "make it shorter")
	})
	t.Run("workflow-library: Conversation left out", func(t *testing.T) {
		s := begin(t, t.TempDir(), t.TempDir())
		id := s.imports(flow("start > a, a > end"))
		s.changed(id, s.wrote(id, wish), change{"answer": "I kept it as it is."})
		res, err := s.files.ExportWorkflow(t.Context(), connect.NewRequest(&factoryv1.ExportWorkflowRequest{Id: id}))
		if err != nil {
			t.Fatal(err)
		}
		if file := string(res.Msg.GetFile()); strings.Contains(file, wish) || strings.Contains(file, "I kept it") {
			t.Errorf("got %s; want no message", file)
		}
	})
}

func TestMessageDuringARun(t *testing.T) {
	t.Parallel()
	// message is what the separate agent receives, once the session was told to start it.
	message := func(t *testing.T, s *session, told string) string {
		has(t, told, "separate agent", "message-")
		return messageOf(t, s.call("current_step", key(t, told), "helper"))
	}
	t.Run("workflow-assistant: Handled after the step", func(t *testing.T) {
		s := begin(t, t.TempDir(), t.TempDir())
		edited := s.imports(flow("start > x, x > end"))
		s.follows(flow("start > a, a > b, b > end"))
		s.says(edited, wish, "")
		if got := s.shows(edited).GetConversation().GetWaiting(); got != factoryv1.Waiting_WAITING_AFTER_STEP {
			t.Errorf("got %v; want it after the step", got)
		}
		if told := s.call("current_step", nil, ""); strings.Contains(told, "message-") {
			t.Errorf("got %q; want only the step", told)
		}
		told := s.call("finish_step", finish("a"), "")
		has(t, told, "Do b.")
		id := message(t, s, told)
		if s.write("x", "helper").Refused == "" {
			t.Error("the agent that answers changed a file")
		}
		if did := s.write("y", ""); did.Refused != "" {
			t.Errorf("the run is held back: %s", did.Refused)
		}
		has(t, s.call("change_workflow", change{"message": id, "answer": "Done.", "name": "New name"}, "helper"),
			"Your work is done")
		if got := s.shows(
			edited,
		); got.GetWorkflow().GetName() != "New name" ||
			len(got.GetConversation().GetMessages()) != 2 {
			t.Errorf("got %v; want it answered", got)
		}
		for _, visit := range s.view(s.run).GetRun().GetVisits() {
			for _, entry := range visit.GetEntries() {
				if strings.Contains(entry.GetText(), wish) {
					t.Error("the message is in the conversation of the run")
				}
			}
		}
		if again := s.call("current_step", nil, ""); strings.Contains(again, "message-") {
			t.Error("the session is told to start the agent again")
		}
		s.calls("finish_step", finish("b"), "")
		s.becomes(s.run, "finished", func(v *factoryv1.WatchRunResponse) bool { return v.GetRun().GetEndedAt() != nil })
	})
	t.Run("workflow-assistant: Run waiting for the developer", func(t *testing.T) {
		s := begin(t, t.TempDir(), t.TempDir())
		edited := s.imports(flow("start > x, x > end"))
		s.follows(flow("start > a, a > end"))
		asking := s.calls("ask", change{"question": "Which color?"}, "")
		s.waits(asking)
		s.says(edited, wish, "")
		id := message(t, s, s.answered(asking))
		has(t, s.call("change_workflow", change{"message": id, "answer": "Done."}, "helper"), "Your work is done")
		if got := s.shows(edited).GetConversation(); got.GetWaiting() != 0 || len(got.GetMessages()) != 2 {
			t.Errorf("got %v; want it answered", got)
		}
		answer := s.calls("listen", nil, "")
		s.waits(answer)
		s.mustAnswer(&factoryv1.Answer{Text: "Blue"})
		has(t, s.answered(answer), "Blue")
	})
}

func TestEverySettingIsExplained(t *testing.T) {
	t.Parallel()
	seen := map[protoreflect.FullName]bool{}
	var look func(protoreflect.MessageDescriptor)
	look = func(m protoreflect.MessageDescriptor) {
		if seen[m.FullName()] {
			return
		}
		seen[m.FullName()] = true
		for i := range m.Fields().Len() {
			field := m.Fields().Get(i)
			if field.JSONName() == "position" {
				continue
			}
			if !strings.Contains(format, field.JSONName()) {
				t.Errorf("%s is not explained to Claude", field.FullName())
			}
			if inside := field.Message(); inside != nil {
				look(inside)
			}
			for v := 1; field.Enum() != nil && v < field.Enum().Values().Len(); v++ {
				if name := string(field.Enum().Values().Get(v).Name()); !strings.Contains(format, name) {
					t.Errorf("%s is not explained to Claude", name)
				}
			}
		}
	}
	look((&factoryv1.Step{}).ProtoReflect().Descriptor())
}
