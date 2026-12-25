package library_test

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"google.golang.org/protobuf/proto"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/library"
	"github.com/c18t-com/ai-node-factory/server/workflow"
)

const (
	saved     = factoryv1.SaveState_SAVE_STATE_SAVED
	notSaved  = factoryv1.SaveState_SAVE_STATE_NOT_SAVED
	elsewhere = factoryv1.SaveState_SAVE_STATE_CHANGED_ELSEWHERE
)

// session is one session on a folder of workflows.
type session struct {
	*library.Library
	t *testing.T
}

func open(t *testing.T, folder string) session {
	t.Helper()
	l, err := library.Open(folder)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = l.Close() })
	return session{l, t}
}

func (s session) importComplete() string {
	s.t.Helper()
	content, err := os.ReadFile("../workflow/testdata/complete.json")
	if err != nil {
		s.t.Fatal(err)
	}
	id, err := s.Import(content)
	if err != nil {
		s.t.Fatal(err)
	}
	return id
}

func (s session) rename(id, name string) {
	s.t.Helper()
	err := s.Edit(id, func(w *factoryv1.Workflow) error {
		w.Name = name
		return nil
	})
	if err != nil {
		s.t.Fatal(err)
	}
}

func (s session) shows(id, name string, state factoryv1.SaveState) {
	s.t.Helper()
	view, _, err := s.Get(id)
	if err != nil {
		s.t.Fatal(err)
	}
	if view.Workflow.GetName() != name || view.State != state {
		s.t.Errorf("got %q, %v; want %q, %v", view.Workflow.GetName(), view.State, name, state)
	}
}

func TestChangeIsThereInANewSession(t *testing.T) {
	folder := t.TempDir()
	first := open(t, folder)
	id := first.importComplete()
	first.rename(id, "Renamed")
	first.shows(id, "Renamed", saved)
	// The first session is not closed, as when it is killed.
	open(t, folder).shows(id, "Renamed", saved)
}

func TestImpossibleChangeIsRefused(t *testing.T) {
	s := open(t, t.TempDir())
	id := s.importComplete()
	err := s.Edit(id, func(w *factoryv1.Workflow) error {
		w.Steps = w.GetSteps()[1:]
		w.Name = "Without a start"
		return nil
	})
	if err != workflow.ErrStart {
		t.Errorf("got %v; want %v", err, workflow.ErrStart)
	}
	s.shows(id, "Complete", saved)
}

func TestDiskThatRefuses(t *testing.T) {
	folder := t.TempDir()
	synctest.Test(t, func(t *testing.T) {
		s := open(t, folder)
		id := s.importComplete()
		// A folder where the file is prepared: writing fails, on every system.
		obstacle := filepath.Join(folder, id+".tmp")
		if err := os.Mkdir(obstacle, 0o700); err != nil {
			t.Fatal(err)
		}
		s.rename(id, "Kept")
		s.shows(id, "Kept", notSaved)
		s.rename(id, "Kept again")
		synctest.Sleep(10 * time.Second)
		s.shows(id, "Kept again", notSaved)
		open(t, folder).shows(id, "Complete", saved)

		if err := os.Remove(obstacle); err != nil {
			t.Fatal(err)
		}
		synctest.Sleep(10 * time.Second)
		s.shows(id, "Kept again", saved)
		open(t, folder).shows(id, "Kept again", saved)
	})
}

func conflict(t *testing.T) (first, second session, folder, id string) {
	t.Helper()
	folder = t.TempDir()
	first, second = open(t, folder), open(t, folder)
	id = first.importComplete()
	second.shows(id, "Complete", saved)
	first.rename(id, "First")
	second.rename(id, "Second")
	second.shows(id, "Second", elsewhere)
	return first, second, folder, id
}

func TestChangedElsewhere(t *testing.T) {
	first, second, folder, id := conflict(t)
	second.rename(id, "Second again")
	second.shows(id, "Second again", elsewhere)
	first.shows(id, "First", saved)
	open(t, folder).shows(id, "First", saved)
}

func TestLoadTheOtherVersion(t *testing.T) {
	_, second, folder, id := conflict(t)
	if err := second.LoadOther(id); err != nil {
		t.Fatal(err)
	}
	second.shows(id, "First", saved)
	second.rename(id, "After")
	open(t, folder).shows(id, "After", saved)
}

func TestKeepAsCopy(t *testing.T) {
	_, second, folder, id := conflict(t)
	copied, err := second.KeepAsCopy(id)
	if err != nil {
		t.Fatal(err)
	}
	for _, s := range []session{second, open(t, folder)} {
		s.shows(copied, "Second (copy)", saved)
		s.shows(id, "First", saved)
	}
}

func TestTwoSessionsSaveAtOnce(t *testing.T) {
	folder := t.TempDir()
	first, second := open(t, folder), open(t, folder)
	id := first.importComplete()
	second.shows(id, "Complete", saved)
	for round := range 30 {
		var both sync.WaitGroup
		both.Go(func() { first.rename(id, fmt.Sprint("first ", round)) })
		both.Go(func() { second.rename(id, fmt.Sprint("second ", round)) })
		both.Wait()
		winners := 0
		for _, s := range []session{first, second} {
			view, _, err := s.Get(id)
			if err != nil {
				t.Fatal(err)
			}
			if view.State == saved {
				winners++
				open(t, folder).shows(id, view.Workflow.GetName(), saved)
			}
			if err := s.LoadOther(id); err != nil {
				t.Fatal(err)
			}
		}
		if winners != 1 {
			t.Fatalf("%d sessions think that they saved; want 1", winners)
		}
	}
}

func TestExportThenImport(t *testing.T) {
	s := open(t, t.TempDir())
	id := s.importComplete()
	exported, err := s.Export(id)
	if err != nil {
		t.Fatal(err)
	}
	var ids []string
	for range 2 {
		again, err := s.Import(exported)
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, again)
	}
	original, _, err := s.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	imported, _, err := s.Get(ids[0])
	if err != nil {
		t.Fatal(err)
	}
	want := proto.CloneOf(original.Workflow)
	want.Id = ids[0]
	if !proto.Equal(imported.Workflow, want) {
		t.Errorf("got %v; want %v", imported.Workflow, want)
	}
	s.rename(ids[0], "Changed")
	s.shows(ids[1], "Complete", saved)
	s.shows(id, "Complete", saved)
}

func TestRefusedFileAddsNothing(t *testing.T) {
	folder := t.TempDir()
	if _, err := open(t, folder).Import([]byte("nope")); err != workflow.ErrNotJSON {
		t.Errorf("got %v; want %v", err, workflow.ErrNotJSON)
	}
	files, err := filepath.Glob(filepath.Join(folder, "*.json"))
	if err != nil || len(files) != 0 {
		t.Errorf("got files %v, %v; want none", files, err)
	}
}

func TestFilesOutsideTheFolderAreOutOfReach(t *testing.T) {
	folder := t.TempDir()
	inside := open(t, filepath.Join(folder, "workflows"))
	id := open(t, folder).importComplete()
	for _, path := range []string{"../" + id, filepath.Join(folder, id)} {
		if _, _, err := inside.Get(path); err == nil {
			t.Errorf("%s was read", path)
		}
	}
	if _, _, err := inside.Get("GONE"); !errors.Is(err, library.ErrNotFound) {
		t.Errorf("got %v; want %v", err, library.ErrNotFound)
	}
}

func TestCommandsStayToAccept(t *testing.T) {
	any := &factoryv1.ClaudeStep{Commands: factoryv1.CommandRule_COMMAND_RULE_RUN}
	refused := &factoryv1.ClaudeStep{
		Commands: factoryv1.CommandRule_COMMAND_RULE_REFUSE, AllowedCommands: []string{"rm -r build"},
	}
	claude := func(w *factoryv1.Workflow) *factoryv1.ClaudeStep { return workflow.Step(w, "a").GetClaude() }
	for name, c := range map[string]struct {
		imported *factoryv1.ClaudeStep
		change   func(w *factoryv1.Workflow)
		want     []string
	}{
		"step renamed": {any, func(w *factoryv1.Workflow) {
			workflow.Step(w, "a").Name = "Build"
		}, []string{`Any command that Claude chooses, at the step "Build"`}},
		"step copied, then the first one removed": {any, func(w *factoryv1.Workflow) {
			workflow.Step(w, "a").Id = "b"
		}, []string{`Any command that Claude chooses, at the step "A"`}},
		"copied, then written in another folder": {refused, func(w *factoryv1.Workflow) {
			w.Steps = append(w.GetSteps(), &factoryv1.Step{Id: "b", Kind: &factoryv1.Step_Check{Check: &factoryv1.Check{
				Commands: []*factoryv1.Command{{Id: "c", Run: "rm -r build", Folder: "web/"}},
			}}})
		}, []string{"rm -r build (in web)"}},
		"rule changed": {refused, func(w *factoryv1.Workflow) {
			claude(w).Commands = factoryv1.CommandRule_COMMAND_RULE_UNSPECIFIED
		}, []string{"rm -r build"}},
		"command replaced by the developer": {refused, func(w *factoryv1.Workflow) {
			claude(w).Commands = factoryv1.CommandRule_COMMAND_RULE_UNSPECIFIED
			claude(w).AllowedCommands = []string{"npm test"}
		}, nil},
	} {
		t.Run(name, func(t *testing.T) {
			s := open(t, filepath.Join(t.TempDir(), "workflows"))
			content, err := workflow.Encode(&factoryv1.Workflow{Steps: []*factoryv1.Step{
				{Id: "start", Kind: &factoryv1.Step_Start{Start: &factoryv1.Start{}}},
				{Id: "a", Name: "A", Kind: &factoryv1.Step_Claude{Claude: c.imported}},
			}})
			if err != nil {
				t.Fatal(err)
			}
			id, err := s.Import(content)
			if err != nil {
				t.Fatal(err)
			}
			if err := s.Edit(id, func(w *factoryv1.Workflow) error {
				c.change(w)
				return nil
			}); err != nil {
				t.Fatal(err)
			}
			if got := s.ToAccept(id); !slices.Equal(got, c.want) {
				t.Errorf("got %q to accept; want %q", got, c.want)
			}
			if err := s.Accept(id, c.want); err != nil {
				t.Fatal(err)
			}
			if got := s.ToAccept(id); len(got) != 0 {
				t.Errorf("got %q once accepted; want nothing", got)
			}
		})
	}
}
