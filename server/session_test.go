package main

import (
	"context"
	"net/http"
	"net/http/cookiejar"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"testing"
	"time"

	"connectrpc.com/connect"

	"github.com/c18t-com/ai-node-factory/server/fakeclaude"
	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/gen/factory/v1/factoryv1connect"
	"github.com/c18t-com/ai-node-factory/server/workflow"
)

var program string

func TestMain(m *testing.M) {
	// A program already built, such as the one of a release.
	if program = os.Getenv("FACTORY_PROGRAM"); program != "" {
		os.Exit(m.Run())
	}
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

// session is a fake Claude with its page.
type session struct {
	*fakeclaude.Claude
	t       *testing.T
	home    string
	address string
	browser *http.Client
	runs    factoryv1connect.RunServiceClient
	files   factoryv1connect.WorkflowServiceClient
	around  factoryv1connect.SessionServiceClient
	// flow is the last workflow imported, run the last one started.
	flow, run string
}

// open starts a session, without the skill.
func open(t *testing.T, home, folder string) *session {
	t.Helper()
	claude, err := fakeclaude.Open(context.Background(), program, home, folder)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = claude.Close() })
	return &session{Claude: claude, t: t, home: home}
}

// begin starts a session and its skill, then its page like the browser does.
func begin(t *testing.T, home, folder string) *session {
	t.Helper()
	s := open(t, home, folder)
	s.call("open_page", nil, "")
	opened := s.Opened()
	if len(opened) != 1 {
		t.Fatalf("the browser opened %v; want one address", opened)
	}
	s.visit(opened[0])
	return s
}

// visit opens the page like the browser does.
func (s *session) visit(address string) {
	s.t.Helper()
	jar, err := cookiejar.New(nil)
	if err != nil {
		s.t.Fatal(err)
	}
	s.browser = &http.Client{Jar: jar}
	res, err := s.browser.Get(address)
	if err != nil {
		s.t.Fatal(err)
	}
	_ = res.Body.Close()
	s.address = "http://" + res.Request.URL.Host
	s.runs = factoryv1connect.NewRunServiceClient(s.browser, s.address)
	s.files = factoryv1connect.NewWorkflowServiceClient(s.browser, s.address)
	s.around = factoryv1connect.NewSessionServiceClient(s.browser, s.address)
}

func (s *session) call(tool string, input map[string]any, agent string) string {
	s.t.Helper()
	ctx, cancel := context.WithTimeout(s.t.Context(), 10*time.Second)
	defer cancel()
	text, err := s.Call(ctx, tool, input, agent)
	if err != nil {
		s.t.Fatalf("%s: %v", tool, err)
	}
	return text
}

// calling is a call that waits.
type calling chan string

func (s *session) calls(tool string, input map[string]any, agent string) calling {
	s.t.Helper()
	answer := make(calling, 1)
	go func() {
		text, err := s.Call(s.t.Context(), tool, input, agent)
		if err != nil {
			text = "error: " + err.Error()
		}
		answer <- text
	}()
	return answer
}

func (s *session) answered(c calling) string {
	s.t.Helper()
	select {
	case text := <-c:
		return text
	case <-time.After(10 * time.Second):
		s.t.Fatal("the call still waits")
		return ""
	}
}

func (s *session) waits(c calling) {
	s.t.Helper()
	select {
	case text := <-c:
		s.t.Fatalf("got %q; want the call to wait", text)
	case <-time.After(300 * time.Millisecond):
	}
}

// do makes an action and tells whether, and why, it was refused.
func (s *session) do(tool string, input map[string]any, agent string) fakeclaude.Did {
	s.t.Helper()
	did, err := s.Do(tool, input, agent)
	if err != nil {
		s.t.Fatal(err)
	}
	return did
}

func (s *session) write(file, agent string) fakeclaude.Did {
	s.t.Helper()
	return s.do("Write", map[string]any{"file_path": filepath.Join(s.Folder, file), "content": "one\n"}, agent)
}

func (s *session) bash(command, agent string) fakeclaude.Did {
	s.t.Helper()
	return s.do("Bash", map[string]any{"command": command}, agent)
}

func (s *session) exists(file string) bool {
	_, err := os.Stat(filepath.Join(s.Folder, file))
	return err == nil
}

func (s *session) hook(event string, more map[string]any) fakeclaude.Said {
	s.t.Helper()
	said, err := s.Hook(event, more)
	if err != nil {
		s.t.Fatal(err)
	}
	return said
}

// imports adds a workflow, whose commands are accepted when it starts.
func (s *session) imports(w *factoryv1.Workflow) string {
	s.t.Helper()
	content, err := workflow.Encode(w)
	if err != nil {
		s.t.Fatal(err)
	}
	res, err := s.files.ImportWorkflow(
		s.t.Context(),
		connect.NewRequest(&factoryv1.ImportWorkflowRequest{File: content}),
	)
	if err != nil {
		s.t.Fatal(err)
	}
	s.flow = res.Msg.GetId()
	return s.flow
}

func (s *session) starts(id, request string) string {
	s.t.Helper()
	req := &factoryv1.StartRunRequest{Workflow: id, Request: request}
	for {
		res, err := s.runs.StartRun(s.t.Context(), connect.NewRequest(req))
		if err != nil {
			s.t.Fatal(err)
		}
		if res.Msg.GetId() != "" {
			s.run = res.Msg.GetId()
			return s.run
		}
		req.Accepted = res.Msg.GetToAccept()
	}
}

const request = "Add an export of the orders"

// follows starts a workflow and gives the first step to Claude.
func (s *session) follows(w *factoryv1.Workflow) string {
	s.t.Helper()
	s.starts(s.imports(w), request)
	return s.call("listen", nil, "")
}

func on(t *testing.T, w *factoryv1.Workflow) (*session, string) {
	t.Helper()
	s := begin(t, t.TempDir(), t.TempDir())
	return s, s.follows(w)
}

func (s *session) view(id string) *factoryv1.WatchRunResponse {
	s.t.Helper()
	view, err := s.look(id)
	if err != nil {
		s.t.Fatal(err)
	}
	return view
}

func (s *session) look(id string) (*factoryv1.WatchRunResponse, error) {
	ctx, cancel := context.WithCancel(s.t.Context())
	defer cancel()
	watch, err := s.runs.WatchRun(ctx, connect.NewRequest(&factoryv1.WatchRunRequest{Id: id}))
	if err != nil {
		return nil, err
	}
	defer func() { cancel(); _ = watch.Close() }()
	if !watch.Receive() {
		return nil, watch.Err()
	}
	return watch.Msg(), nil
}

// becomes waits until the run is as wanted.
func (s *session) becomes(
	id string,
	what string,
	wanted func(*factoryv1.WatchRunResponse) bool,
) *factoryv1.WatchRunResponse {
	s.t.Helper()
	ctx, cancel := context.WithTimeout(s.t.Context(), 10*time.Second)
	defer cancel()
	watch, err := s.runs.WatchRun(ctx, connect.NewRequest(&factoryv1.WatchRunRequest{Id: id}))
	if err != nil {
		s.t.Fatal(err)
	}
	defer func() { cancel(); _ = watch.Close() }()
	for watch.Receive() {
		if wanted(watch.Msg()) {
			return watch.Msg()
		}
	}
	s.t.Fatalf("the run never becomes %s: %v", what, watch.Err())
	return nil
}

func (s *session) asked(id string) *factoryv1.Ask {
	s.t.Helper()
	return s.becomes(id, "waiting", func(v *factoryv1.WatchRunResponse) bool {
		return len(v.GetRun().GetAsks()) > 0
	}).GetRun().GetAsks()[0]
}

func (s *session) answers(a *factoryv1.Answer) error {
	s.t.Helper()
	if a.GetAsk() == "" {
		a.Ask = s.asked(s.run).GetId()
	}
	_, err := s.runs.AnswerRun(s.t.Context(), connect.NewRequest(&factoryv1.AnswerRunRequest{Id: s.run, Answer: a}))
	return err
}

func (s *session) mustAnswer(a *factoryv1.Answer) {
	s.t.Helper()
	if err := s.answers(a); err != nil {
		s.t.Fatal(err)
	}
}

func (s *session) at(id string) string {
	s.t.Helper()
	visits := s.view(id).GetRun().GetVisits()
	if len(visits) == 0 {
		return ""
	}
	return visits[len(visits)-1].GetStep()
}

func (s *session) isAt(step string) {
	s.t.Helper()
	if at := s.at(s.run); at != step {
		s.t.Errorf("the run is on %q; want %q", at, step)
	}
}

// surroundings waits until what is around the screens is as wanted.
func (s *session) surroundings(
	what string,
	wanted func(*factoryv1.WatchSessionResponse) bool,
) *factoryv1.WatchSessionResponse {
	s.t.Helper()
	ctx, cancel := context.WithTimeout(s.t.Context(), 20*time.Second)
	defer cancel()
	watch, err := s.around.WatchSession(ctx, connect.NewRequest(&factoryv1.WatchSessionRequest{}))
	if err != nil {
		s.t.Fatal(err)
	}
	defer func() { cancel(); _ = watch.Close() }()
	var last *factoryv1.WatchSessionResponse
	for watch.Receive() {
		last = watch.Msg()
		if wanted(last) {
			return last
		}
	}
	s.t.Fatalf("the session never becomes %s: %v, %v", what, last, watch.Err())
	return nil
}

func (s *session) now() *factoryv1.WatchSessionResponse {
	s.t.Helper()
	return s.surroundings("known", func(*factoryv1.WatchSessionResponse) bool { return true })
}

func line(s *factoryv1.WatchSessionResponse, id string) *factoryv1.RunLine {
	for _, l := range s.GetRuns() {
		if l.GetId() == id {
			return l
		}
	}
	return nil
}

func has(t *testing.T, text string, parts ...string) {
	t.Helper()
	for _, part := range parts {
		if !strings.Contains(text, part) {
			t.Errorf("got %q; want it to contain %q", text, part)
		}
	}
}

func hasNot(t *testing.T, text string, parts ...string) {
	t.Helper()
	for _, part := range parts {
		if strings.Contains(text, part) {
			t.Errorf("got %q; want it without %q", text, part)
		}
	}
}

// flow draws a workflow: "a > b, b.fail > a". A step that is not given is a Claude step, "start" and "end" are what they
// say.
func flow(links string, steps ...*factoryv1.Step) *factoryv1.Workflow {
	w := &factoryv1.Workflow{Name: "Flow", Steps: steps}
	known := map[string]bool{}
	for _, s := range steps {
		known[s.GetId()] = true
	}
	add := func(id string) {
		if known[id] {
			return
		}
		known[id] = true
		s := claude(id, nil)
		switch {
		case id == "start":
			s.Kind = &factoryv1.Step_Start{Start: &factoryv1.Start{}}
		case strings.HasPrefix(id, "end"):
			s.Kind = &factoryv1.Step_End{End: &factoryv1.End{}}
		}
		w.Steps = append(w.GetSteps(), s)
	}
	for l := range strings.SplitSeq(links, ",") {
		from, to, _ := strings.Cut(strings.TrimSpace(l), " > ")
		step, output, named := strings.Cut(from, ".")
		if !named {
			output = "out"
		}
		add(step)
		add(to)
		w.Links = append(w.GetLinks(), &factoryv1.Link{From: step, Output: output, To: to})
	}
	return w
}

func claude(id string, set func(*factoryv1.ClaudeStep)) *factoryv1.Step {
	c := &factoryv1.ClaudeStep{Instructions: "Do " + id + "."}
	if set != nil {
		set(c)
	}
	return &factoryv1.Step{Id: id, Name: "Step " + id, Kind: &factoryv1.Step_Claude{Claude: c}}
}

func check(id string, c *factoryv1.Check) *factoryv1.Step {
	for i, command := range c.GetCommands() {
		command.Id = string(rune('a' + i))
	}
	return &factoryv1.Step{Id: id, Name: "Check " + id, Kind: &factoryv1.Step_Check{Check: c}}
}

// posix is a command written for sh, which the terminal of Windows does not speak.
func posix(command string) *factoryv1.Command {
	if runtime.GOOS == "windows" {
		return &factoryv1.Command{Name: command, Run: `sh -c "` + command + `"`}
	}
	return &factoryv1.Command{Run: command}
}

func approval(id string, a *factoryv1.Approval) *factoryv1.Step {
	return &factoryv1.Step{Id: id, Name: "Approval " + id, Kind: &factoryv1.Step_Approval{Approval: a}}
}

func intersection(id string, i *factoryv1.Intersection) *factoryv1.Step {
	i.Paths = []*factoryv1.Path{
		{Id: "small", Name: "Small change", Condition: "It is a small change"},
		{Id: "big", Name: "Big change", Condition: "It is a big change"},
	}
	return &factoryv1.Step{Id: id, Name: "Which size?", Kind: &factoryv1.Step_Intersection{Intersection: i}}
}

func another(id string, other *factoryv1.RunWorkflow) *factoryv1.Step {
	return &factoryv1.Step{Id: id, Name: "Run " + id, Kind: &factoryv1.Step_RunWorkflow{RunWorkflow: other}}
}

func finish(step string) map[string]any {
	return map[string]any{"step": step, "result": step + " is done"}
}

var keyed = regexp.MustCompile(`with key: ((?:step|run|message)-\w+)`)

// key is the one that a separate agent has to give.
func key(t *testing.T, text string) map[string]any {
	t.Helper()
	found := keyed.FindStringSubmatch(text)
	if found == nil {
		t.Fatalf("got %q; want a key for a separate agent", text)
	}
	return map[string]any{"key": found[1]}
}
