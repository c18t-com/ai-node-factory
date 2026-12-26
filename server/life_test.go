package main

import (
	"context"
	"net"
	"net/http"
	"net/url"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"connectrpc.com/connect"
	"github.com/modelcontextprotocol/go-sdk/mcp"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/gen/factory/v1/factoryv1connect"
	"github.com/c18t-com/ai-node-factory/server/run"
	"github.com/c18t-com/ai-node-factory/server/workflow"
)

func TestSession(t *testing.T) {
	t.Parallel()
	path := flow("start > a, a > b, b > c, c > end")
	t.Run("session: First start", func(t *testing.T) {
		folder := filepath.Join(t.TempDir(), "storefront")
		s := begin(t, t.TempDir(), mkdir(t, folder))
		if got := s.now().GetFolder(); got != "storefront" {
			t.Errorf("the page shows the folder %q; want storefront", got)
		}
	})
	t.Run("session: Started again", func(t *testing.T) {
		s := begin(t, t.TempDir(), t.TempDir())
		s.call("open_page", nil, "")
		if opened := s.Opened(); len(opened) != 2 || host(t, opened[0]) != host(t, opened[1]) {
			t.Errorf("the browser opened %v; want the same address twice", opened)
		}
	})
	t.Run("session: Run started from the page", func(t *testing.T) {
		s := begin(t, t.TempDir(), t.TempDir())
		listening := s.calls("listen", nil, "")
		s.waits(listening)
		s.starts(s.imports(path), request)
		has(t, s.answered(listening), "Do a.", request)
	})
	t.Run("session: Two sessions in the same folder", func(t *testing.T) {
		home, folder := t.TempDir(), t.TempDir()
		first, second := begin(t, home, folder), begin(t, home, folder)
		first.follows(path)
		first.surroundings(
			"with its run",
			func(s *factoryv1.WatchSessionResponse) bool { return len(s.GetRuns()) == 1 },
		)
		// Longer than the time between two looks at the disk.
		time.Sleep(2 * refresh)
		if runs := second.now().GetRuns(); len(runs) != 0 {
			t.Errorf("the second session shows %v", runs)
		}
		if one, two := first.now().GetTitle(), second.now().GetTitle(); one == two {
			t.Errorf("both pages are titled %q", one)
		}
	})
	t.Run("session: Shared workflows", func(t *testing.T) {
		home, folder := t.TempDir(), t.TempDir()
		first, second := begin(t, home, folder), begin(t, home, folder)
		id := first.imports(path)
		second.surroundings("with the workflow", func(s *factoryv1.WatchSessionResponse) bool {
			return slices.ContainsFunc(
				s.GetWorkflows(),
				func(c *factoryv1.WorkflowCard) bool { return c.GetPreview().GetId() == id },
			)
		})
	})
	t.Run("session: Page closed during a run", func(t *testing.T) {
		s, _ := on(t, path)
		// No page is open: each look at the run is a page of its own.
		s.call("say", map[string]any{"text": "Half way there"}, "")
		s.call("finish_step", finish("a"), "")
		v := s.view(s.run)
		if s.isAt("b"); v.GetRun().GetVisits()[1].GetEntries()[0].GetText() != "Half way there" {
			t.Errorf("got %v; want what was said meanwhile", v.GetRun().GetVisits())
		}
	})
	t.Run("session: Paused by the end of the session", func(t *testing.T) {
		home, folder := t.TempDir(), t.TempDir()
		first := begin(t, home, folder)
		first.follows(path)
		first.call("finish_step", finish("a"), "")
		first.call("finish_step", finish("b"), "")
		if err := first.Close(); err != nil {
			t.Fatal(err)
		}
		v := begin(t, home, folder).view(first.run)
		if v.GetState() != factoryv1.RunState_RUN_STATE_PAUSED || run.Current(v.GetRun()).GetStep() != "c" {
			t.Errorf("got %v on %v; want it paused on c", v.GetState(), run.Current(v.GetRun()))
		}
	})
	t.Run("session: Resumed in a new session", func(t *testing.T) {
		home, folder := t.TempDir(), t.TempDir()
		first := begin(t, home, folder)
		first.follows(path)
		first.call("finish_step", finish("a"), "")
		first.call("finish_step", finish("b"), "")
		if err := first.Close(); err != nil {
			t.Fatal(err)
		}
		second := begin(t, home, folder)
		if err := second.resume(first.run); err != nil {
			t.Fatal(err)
		}
		has(t, second.call("listen", nil, ""), "Do c.")
		if !second.view(first.run).GetOurs() {
			t.Error("the run does not belong to the new session")
		}
		if err := begin(t, home, folder).resume(first.run); err == nil {
			t.Error("a third session took the run of a session that is alive")
		}
	})
	t.Run("session: Another folder", func(t *testing.T) {
		home := t.TempDir()
		first := begin(t, home, t.TempDir())
		first.follows(path)
		if err := first.Close(); err != nil {
			t.Fatal(err)
		}
		other := begin(t, home, t.TempDir())
		if runs := other.now().GetRuns(); len(runs) != 0 {
			t.Errorf("another folder shows %v", runs)
		}
		if err := other.resume(first.run); err == nil {
			t.Error("another folder resumed the run")
		}
	})
}

func TestReachableOnlyByTheDeveloper(t *testing.T) {
	t.Parallel()
	t.Run("session: Another machine", func(t *testing.T) {
		s := begin(t, t.TempDir(), t.TempDir())
		_, port, err := net.SplitHostPort(strings.TrimPrefix(s.address, "http://"))
		if err != nil {
			t.Fatal(err)
		}
		// The addresses that other machines use for this one.
		addresses, err := net.InterfaceAddrs()
		if err != nil {
			t.Fatal(err)
		}
		for _, address := range addresses {
			ip, _, err := net.ParseCIDR(address.String())
			if err != nil || ip.IsLoopback() || ip.To4() == nil {
				continue
			}
			link, err := net.DialTimeout("tcp", net.JoinHostPort(ip.String(), port), time.Second)
			if err == nil {
				_ = link.Close()
				t.Errorf("the page answers on %s", ip)
			}
		}
	})
	t.Run("the address opened by the skill works once", func(t *testing.T) {
		s := begin(t, t.TempDir(), t.TempDir())
		res, err := http.Get(s.Opened()[0])
		if err != nil {
			t.Fatal(err)
		}
		_ = res.Body.Close()
		if res.StatusCode != http.StatusForbidden {
			t.Errorf("a second browser got %s", res.Status)
		}
	})
	t.Run("session: Another website", func(t *testing.T) {
		s := begin(t, t.TempDir(), t.TempDir())
		before := len(s.now().GetWorkflows())
		for name, from := range map[string]struct {
			client *http.Client
			change func(*http.Request)
		}{
			"another name for this machine": {s.browser, func(r *http.Request) { r.Host = "evil.example" }},
			"another page":                  {s.browser, func(r *http.Request) { r.Header.Set("Origin", "https://evil.example") }},
			"a frame without an origin":     {s.browser, func(r *http.Request) { r.Header.Set("Origin", "null") }},
			"no secret":                     {http.DefaultClient, func(*http.Request) {}},
		} {
			req, err := http.NewRequest(http.MethodPost,
				s.address+factoryv1connect.WorkflowServiceCreateWorkflowProcedure, strings.NewReader("{}"))
			if err != nil {
				t.Fatal(err)
			}
			req.Header.Set("Content-Type", "application/json")
			from.change(req)
			res, err := from.client.Do(req)
			if err != nil {
				t.Fatal(err)
			}
			_ = res.Body.Close()
			if res.StatusCode != http.StatusForbidden {
				t.Errorf("%s: %s", name, res.Status)
			}
		}
		if after := len(s.now().GetWorkflows()); after != before {
			t.Errorf("there are %d workflows; want %d", after, before)
		}
	})
	t.Run("the hooks need the secret of the session", func(t *testing.T) {
		s, _ := on(t, flow("start > a, a > end"))
		// This would pause the run.
		speaks := `{"hook_event_name": "UserPromptSubmit", "prompt": "Stop"}`
		for name, secret := range map[string]string{
			"no secret": "", "an empty secret": "Bearer ", "another secret": "Bearer another",
		} {
			req, err := http.NewRequest(http.MethodPost, s.address+"/hook", strings.NewReader(speaks))
			if err != nil {
				t.Fatal(err)
			}
			if secret != "" {
				req.Header.Set("Authorization", secret)
			}
			// Even the page, which has its own secret.
			res, err := s.browser.Do(req)
			if err != nil {
				t.Fatal(err)
			}
			_ = res.Body.Close()
			if res.StatusCode != http.StatusForbidden {
				t.Errorf("%s: %s", name, res.Status)
			}
		}
		if why := s.view(s.run).GetRun().GetPause(); why != factoryv1.Pause_PAUSE_UNSPECIFIED {
			t.Errorf("the run is paused: %s", why)
		}
		// The same words from the hook of the session do pause it.
		s.hook("UserPromptSubmit", map[string]any{"prompt": "Stop"})
		if why := s.view(s.run).GetRun().GetPause(); why != factoryv1.Pause_PAUSE_TERMINAL {
			t.Errorf("got the pause %s; want the one of the terminal", why)
		}
	})
}

// inside runs the server in the test itself, whose clock can be moved.
func inside(t *testing.T) (*app, func(tool string, input map[string]any) string) {
	t.Helper()
	a, err := newApp(filepath.Join(t.TempDir(), "home"), func(string) error { return nil })
	if err != nil {
		t.Fatal(err)
	}
	a.folder = t.TempDir()
	here, there := mcp.NewInMemoryTransports()
	link, err := a.tools().Connect(t.Context(), here, nil)
	if err != nil {
		t.Fatal(err)
	}
	client, err := mcp.NewClient(&mcp.Implementation{Name: "fake-claude"}, nil).Connect(t.Context(), there, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_ = client.Close()
		_ = link.Wait()
		_ = a.close()
	})
	return a, func(tool string, input map[string]any) string {
		result, err := client.CallTool(context.Background(), &mcp.CallToolParams{Name: tool, Arguments: input})
		if err != nil {
			return "error: " + err.Error()
		}
		return result.Content[0].(*mcp.TextContent).Text
	}
}

func (a *app) startNow(t *testing.T, w *factoryv1.Workflow) string {
	t.Helper()
	content, err := workflow.Encode(w)
	if err != nil {
		t.Fatal(err)
	}
	id, err := a.library.Import(content)
	if err != nil {
		t.Fatal(err)
	}
	res, err := runHandler{a}.StartRun(t.Context(), connect.NewRequest(&factoryv1.StartRunRequest{
		Workflow: id, Request: request, Accepted: a.library.ToAccept(id),
	}))
	if err != nil {
		t.Fatal(err)
	}
	return res.Msg.GetId()
}

func TestLongWaits(t *testing.T) {
	t.Parallel()
	path := flow("start > a, a > b, b > end")
	t.Run("session: Long wait", func(t *testing.T) {
		synctest.Test(t, func(t *testing.T) {
			a, call := inside(t)
			listening := make(chan string, 1)
			go func() { listening <- call("listen", nil) }()
			time.Sleep(5 * time.Hour)
			a.startNow(t, path)
			has(t, <-listening, "Do a.")
		})
	})
	t.Run("path-following: Long wait for an answer", func(t *testing.T) {
		synctest.Test(t, func(t *testing.T) {
			a, call := inside(t)
			id := a.startNow(t, path)
			call("listen", nil)
			asking := make(chan string, 1)
			go func() { asking <- call("ask", map[string]any{"question": "Which one?"}) }()
			time.Sleep(12 * time.Hour)
			if err := a.change(id, func(r *factoryv1.Run) error {
				return run.Answer(r, &factoryv1.Answer{Ask: r.GetAsks()[0].GetId(), Text: "banana"}, time.Now())
			}); err != nil {
				t.Fatal(err)
			}
			has(t, <-asking, "banana")
			has(t, call("finish_step", map[string]any{"step": "a", "result": "done"}), "Do b.")
		})
	})
}

func host(t *testing.T, address string) string {
	t.Helper()
	parsed, err := url.Parse(address)
	if err != nil {
		t.Fatal(err)
	}
	return parsed.Host
}
