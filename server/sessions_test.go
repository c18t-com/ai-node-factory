package main

import (
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"testing"

	"connectrpc.com/connect"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
)

// lines waits until the sessions listed in the page are as wanted.
func (s *session) lines(what string, wanted func([]*factoryv1.SessionLine) bool) []*factoryv1.SessionLine {
	s.t.Helper()
	return s.surroundings(what, func(now *factoryv1.WatchSessionResponse) bool {
		return wanted(now.GetSessions())
	}).GetSessions()
}

func count(n int) func([]*factoryv1.SessionLine) bool {
	return func(all []*factoryv1.SessionLine) bool { return len(all) == n }
}

// in starts the skill in a folder of this name.
func in(t *testing.T, home, name string) *session {
	t.Helper()
	return begin(t, home, mkdir(t, filepath.Join(t.TempDir(), name)))
}

// other gives the line of the only other session.
func (s *session) other() *factoryv1.SessionLine {
	s.t.Helper()
	for _, line := range s.lines("with another session", count(2)) {
		if !line.GetHere() {
			return line
		}
	}
	s.t.Fatal("both sessions are the one of this page")
	return nil
}

func (s *session) stop(id string) {
	s.t.Helper()
	req := connect.NewRequest(&factoryv1.StopSessionRequest{Id: id})
	if _, err := s.around.StopSession(s.t.Context(), req); err != nil {
		s.t.Fatal(err)
	}
}

func TestSessions(t *testing.T) {
	t.Parallel()
	path := flow("start > a, a > b, b > end")
	t.Run("session: Sessions of the machine", func(t *testing.T) {
		home := t.TempDir()
		storefront, billing := in(t, home, "storefront"), in(t, home, "billing")
		billing.follows(path)
		all := storefront.lines("with billing at work", func(all []*factoryv1.SessionLine) bool {
			return len(all) == 2 && all[0].GetState() == factoryv1.RunState_RUN_STATE_WORKING
		})
		if all[0].GetName() != "billing" || all[0].GetStatus() != request || all[0].GetHere() || !all[0].GetHasRun() {
			t.Errorf("got %v; want billing with the title of its run", all[0])
		}
		if all[1].GetName() != "storefront" || !all[1].GetHere() || all[1].GetHasRun() {
			t.Errorf("got %v; want storefront, the session of this page", all[1])
		}
	})
	t.Run("session: Another session ends", func(t *testing.T) {
		home := t.TempDir()
		storefront, closed, killed := in(t, home, "storefront"), in(t, home, "billing"), in(t, home, "billing")
		storefront.lines("with the three sessions", count(3))
		if err := closed.Close(); err != nil {
			t.Fatal(err)
		}
		storefront.lines("without the closed one", count(2))
		if err := killed.Signal(os.Kill); err != nil {
			t.Fatal(err)
		}
		storefront.lines("without the killed one", count(1))
	})
	t.Run("session: Session in a worktree", func(t *testing.T) {
		folder := mkdir(t, filepath.Join(t.TempDir(), "remove-member"))
		for _, repository := range []string{"/code/meshploy/.git", "/code/meshploy/.bare", "/code/meshploy.git"} {
			link := "gitdir: " + repository + "/worktrees/remove-member\n"
			if err := os.WriteFile(filepath.Join(folder, ".git"), []byte(link), 0o600); err != nil {
				t.Fatal(err)
			}
			line := begin(t, t.TempDir(), folder).now().GetSessions()[0]
			if line.GetName() != "meshploy" || line.GetWorktree() != "remove-member" {
				t.Errorf("%s: got %v; want meshploy, remove-member", repository, line)
			}
		}
	})
	t.Run("session: Search in the sessions", func(t *testing.T) {
		home := t.TempDir()
		storefront := in(t, home, "storefront")
		in(t, home, "Facturation-été")
		wanted := storefront.other().GetId()
		for text, want := range map[string]string{"ETE": wanted, "nothing": ""} {
			res, err := storefront.around.Search(t.Context(), connect.NewRequest(&factoryv1.SearchRequest{Text: text}))
			if err != nil {
				t.Fatal(err)
			}
			if got := strings.Join(res.Msg.GetSessions(), " "); got != want {
				t.Errorf("%q finds %q; want %q", text, got, want)
			}
		}
	})
	t.Run("the page of another session opens once", func(t *testing.T) {
		home := t.TempDir()
		storefront, billing := in(t, home, "storefront"), in(t, home, "billing")
		req := connect.NewRequest(&factoryv1.OpenSessionRequest{Id: storefront.other().GetId()})
		res, err := storefront.around.OpenSession(t.Context(), req)
		if err != nil {
			t.Fatal(err)
		}
		if host(t, res.Msg.GetAddress()) != host(t, billing.address) {
			t.Errorf("got the address %s; want the one of billing", res.Msg.GetAddress())
		}
		storefront.visit(res.Msg.GetAddress())
		if got := storefront.now().GetFolder(); got != "billing" {
			t.Errorf("the page shows %q; want billing", got)
		}
	})
	t.Run("only a session can ask another one", func(t *testing.T) {
		s := in(t, t.TempDir(), "storefront")
		for _, what := range []string{"/open", "/stop"} {
			// Even the page, which has its own secret.
			res, err := s.browser.Post(s.address+what, "", nil)
			if err != nil {
				t.Fatal(err)
			}
			_ = res.Body.Close()
			if res.StatusCode != http.StatusForbidden {
				t.Errorf("%s: %s", what, res.Status)
			}
		}
		s.now()
	})
}

func TestStopASession(t *testing.T) {
	t.Parallel()
	path := flow("start > a, a > b, b > end")
	// stopped starts a run in billing, then stops this session from the page of storefront.
	stopped := func(t *testing.T) (storefront, billing *session) {
		t.Helper()
		home := t.TempDir()
		storefront, billing = in(t, home, "storefront"), in(t, home, "billing")
		billing.follows(path)
		storefront.stop(storefront.other().GetId())
		storefront.lines("without billing", count(1))
		return storefront, billing
	}
	t.Run("session: Session stopped", func(t *testing.T) {
		home := t.TempDir()
		storefront, billing := in(t, home, "storefront"), in(t, home, "billing")
		billing.follows(path)
		watch, err := billing.around.WatchSession(t.Context(), connect.NewRequest(&factoryv1.WatchSessionRequest{}))
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = watch.Close() }()
		storefront.stop(storefront.other().GetId())
		storefront.lines("without billing", count(1))
		ended := false
		for watch.Receive() {
			ended = watch.Msg().GetEnded()
		}
		if !ended {
			t.Error("the page of billing does not know that its session has ended")
		}
		if _, err := http.Get(billing.address); err == nil {
			t.Error("the server of billing still answers")
		}
		v := begin(t, home, billing.Folder).view(billing.run)
		if v.GetState() != factoryv1.RunState_RUN_STATE_PAUSED {
			t.Errorf("the run is %v; want it paused", v.GetState())
		}
	})
	t.Run("a session stopped from its own page", func(t *testing.T) {
		s := in(t, t.TempDir(), "storefront")
		s.stop(s.now().GetSessions()[0].GetId())
		if _, err := s.around.WatchSession(
			t.Context(),
			connect.NewRequest(&factoryv1.WatchSessionRequest{}),
		); err == nil {
			_, err = http.Get(s.address)
			if err == nil {
				t.Error("its server still answers")
			}
		}
	})
	t.Run("session: Stopped while Claude works", func(t *testing.T) {
		_, billing := stopped(t)
		has(t, billing.write("a.txt", "").Refused, "end your turn")
		has(t, billing.bash("touch b.txt", "").Refused, "end your turn")
		if billing.exists("a.txt") || billing.exists("b.txt") {
			t.Error("a file was changed after the stop")
		}
		billing.hook("Stop", nil)
		billing.hook("UserPromptSubmit", map[string]any{"prompt": "Go on without it"})
		if why := billing.write("a.txt", "").Refused; why != "" {
			t.Errorf("refused once the developer has written: %s", why)
		}
	})
	t.Run("a session stopped while Claude waits", func(t *testing.T) {
		s := in(t, t.TempDir(), "storefront")
		listening := s.calls("listen", nil, "")
		s.waits(listening)
		s.stop(s.now().GetSessions()[0].GetId())
		s.answered(listening)
	})
	t.Run("a terminal closed while Claude waits", func(t *testing.T) {
		if runtime.GOOS == "windows" {
			t.Skip("Windows has no such signal")
		}
		s := in(t, t.TempDir(), "storefront")
		listening := s.calls("listen", nil, "")
		s.waits(listening)
		watch, err := s.around.WatchSession(t.Context(), connect.NewRequest(&factoryv1.WatchSessionRequest{}))
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = watch.Close() }()
		if err := s.Signal(syscall.SIGTERM); err != nil {
			t.Fatal(err)
		}
		ended := false
		for watch.Receive() {
			ended = watch.Msg().GetEnded()
		}
		if !ended {
			t.Error("the page does not know that the session has ended")
		}
	})
	t.Run("a session killed while Claude works", func(t *testing.T) {
		s, _ := on(t, path)
		if err := s.Signal(os.Kill); err != nil {
			t.Fatal(err)
		}
		has(t, s.write("a.txt", "").Refused, "end your turn")
	})
	t.Run("a run already paused leaves the terminal free", func(t *testing.T) {
		home := t.TempDir()
		storefront, billing := in(t, home, "storefront"), in(t, home, "billing")
		billing.follows(path)
		billing.hook("UserPromptSubmit", map[string]any{"prompt": "Wait"})
		storefront.stop(storefront.other().GetId())
		storefront.lines("without billing", count(1))
		if why := billing.write("a.txt", "").Refused; why != "" {
			t.Errorf("refused: %s", why)
		}
	})
	t.Run("session: Started again after a stop", func(t *testing.T) {
		storefront, billing := stopped(t)
		again := begin(t, storefront.home, billing.Folder)
		if err := again.resume(billing.run); err != nil {
			t.Fatal(err)
		}
		has(t, again.call("listen", nil, ""), "Do a.")
	})
}

func TestWokenUp(t *testing.T) {
	t.Parallel()
	s, _ := on(t, flow("start > a, a > end"))
	s.hook("UserPromptSubmit", map[string]any{"prompt": wakeUp + "\n\nDo a."})
	if why := s.view(s.run).GetRun().GetPause(); why != factoryv1.Pause_PAUSE_UNSPECIFIED {
		t.Errorf("the run is paused by the message that wakes Claude up: %s", why)
	}
}
