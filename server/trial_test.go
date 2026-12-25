package main

import (
	"context"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"connectrpc.com/connect"

	"github.com/c18t-com/ai-node-factory/server/fakeclaude"
	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/gen/factory/v1/factoryv1connect"
)

var program string

func TestMain(m *testing.M) {
	dir, err := os.MkdirTemp("", "factory-")
	if err != nil {
		panic(err)
	}
	program = filepath.Join(dir, "factory")
	if runtime.GOOS == "windows" {
		program += ".exe"
	}
	if out, err := exec.Command("go", "build", "-o", program, ".").CombinedOutput(); err != nil {
		panic(string(out))
	}
	code := m.Run()
	_ = os.RemoveAll(dir)
	os.Exit(code)
}

type session struct {
	*fakeclaude.Claude
	t    *testing.T
	home string
}

func open(t *testing.T, home string) session {
	t.Helper()
	claude, err := fakeclaude.Open(t.Context(), program, home)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = claude.Close() })
	return session{claude, t, home}
}

func (s session) gets(want string, input map[string]any, agent string) {
	s.t.Helper()
	if text, err := s.Call(s.t.Context(), "next_step", input, agent); err != nil || !strings.Contains(text, want) {
		s.t.Fatalf("got %q, %v; want %q", text, err, want)
	}
}

// writes checks that writing a file is refused with these words, or goes through when they are empty.
func (s session) writes(file, agent, want string) {
	s.t.Helper()
	refused, err := s.Try("Write", map[string]any{"file_path": "/project/" + file}, agent)
	if err != nil || (want == "") != (refused == "") || !strings.Contains(refused, want) {
		s.t.Fatalf("writing %s: refused with %q, %v; want %q", file, refused, err, want)
	}
}

func (s session) page() factoryv1connect.TrialServiceClient {
	s.t.Helper()
	address, err := os.ReadFile(filepath.Join(s.home, "address"))
	if err != nil {
		s.t.Fatal(err)
	}
	return factoryv1connect.NewTrialServiceClient(http.DefaultClient, "http://"+string(address))
}

func TestTrialPath(t *testing.T) {
	claude := open(t, t.TempDir())
	claude.writes("anything.md", "", "")
	claude.gets(`Step "notes"`, nil, "")
	claude.writes("result.md", "", "not part of")
	claude.writes("notes.md", "", "")
	claude.writes("../elsewhere/notes.md", "", "not part of")
	if said, err := claude.Hook("Stop", nil); err != nil || said.Decision != "block" {
		t.Fatalf("stopping: %+v, %v", said, err)
	}

	claude.gets(`Step "agent"`, map[string]any{"finished": "notes"}, "")
	claude.writes("sub.md", "", "not part of")
	claude.writes("sub.md", "a1", "")
	claude.writes("notes.md", "a1", "not part of")

	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	page := claude.page()
	watch, err := page.WatchTrial(ctx, connect.NewRequest(&factoryv1.WatchTrialRequest{}))
	if err != nil {
		t.Fatal(err)
	}
	type reply struct {
		text string
		err  error
	}
	waiting := make(chan reply, 1)
	go func() {
		text, err := claude.Call(ctx, "next_step", map[string]any{"finished": "agent"}, "a1")
		waiting <- reply{text, err}
	}()
	for !watch.Msg().GetWaiting() {
		if !watch.Receive() {
			t.Fatal("the page never learns that Claude waits: ", watch.Err())
		}
	}
	if said, err := claude.Hook("Stop", nil); err != nil || said.Decision != "" {
		t.Fatalf("waiting for the developer: %+v, %v", said, err)
	}
	if refused, err := claude.Try("Bash", map[string]any{"command": "echo > a"}, ""); err != nil || refused == "" {
		t.Fatalf("a command goes through while the developer is asked, %v", err)
	}
	answer := connect.NewRequest(&factoryv1.AnswerTrialRequest{Answer: "banana"})
	if _, err := page.AnswerTrial(ctx, answer); err != nil {
		t.Fatal(err)
	}
	if got := <-waiting; got.err != nil || !strings.Contains(got.text, "The developer answered: banana") {
		t.Fatalf("got %+v", got)
	}

	claude.gets("finished", map[string]any{"finished": "result"}, "")
	claude.writes("anything.md", "", "")
}

func TestAnotherSessionGoesOn(t *testing.T) {
	home := t.TempDir()
	first := open(t, home)
	first.gets(`Step "notes"`, nil, "")
	first.gets(`Step "agent"`, map[string]any{"finished": "notes"}, "")
	if err := first.Close(); err != nil {
		t.Fatal(err)
	}
	open(t, home).gets(`Step "agent"`, nil, "")
}

func TestServerGoneDuringARun(t *testing.T) {
	claude := open(t, t.TempDir())
	claude.gets(`Step "notes"`, nil, "")
	if err := claude.Close(); err != nil {
		t.Fatal(err)
	}
	claude.writes("notes.md", "", "does not answer")
	if refused, err := claude.Try("Read", map[string]any{"file_path": "/a"}, ""); err != nil || refused != "" {
		t.Fatalf("reading: %q, %v", refused, err)
	}
	path := markerPath(claude.home, claude.Session)
	if err := os.WriteFile(path, []byte("not json"), 0o600); err != nil {
		t.Fatal(err)
	}
	claude.writes("notes.md", "", "does not answer")
	if _, err := claude.Hook("SessionStart", map[string]any{"source": "resume"}); err != nil {
		t.Fatal(err)
	}
	claude.writes("notes.md", "", "")
}

func TestOtherSitesAreRefused(t *testing.T) {
	claude := open(t, t.TempDir())
	address, err := os.ReadFile(filepath.Join(claude.home, "address"))
	if err != nil {
		t.Fatal(err)
	}
	for name, change := range map[string]func(*http.Request){
		"another name for this machine": func(r *http.Request) { r.Host = "evil.example" },
		"another page":                  func(r *http.Request) { r.Header.Set("Origin", "https://evil.example") },
	} {
		req, err := http.NewRequest(http.MethodPost,
			"http://"+string(address)+factoryv1connect.TrialServiceAnswerTrialProcedure, strings.NewReader("{}"))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Content-Type", "application/json")
		change(req)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		_ = res.Body.Close()
		if res.StatusCode != http.StatusForbidden {
			t.Errorf("%s: %s", name, res.Status)
		}
	}
}
