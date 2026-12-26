package main

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/library"
	"github.com/c18t-com/ai-node-factory/server/run"
)

const heartbeat = 20 * time.Second

// caller is what every tool receives.
type caller struct {
	Received []string `json:"received,omitempty" jsonschema:"The receipts named at the end of the last answer"`
	Session  string   `json:"session,omitempty"  jsonschema:"Filled by the plugin"`
	Agent    string   `json:"agent,omitempty"    jsonschema:"Filled by the plugin"`
	Folder   string   `json:"folder,omitempty"   jsonschema:"Filled by the plugin"`
}

type currentStepInput struct {
	caller

	Key string `json:"key,omitempty" jsonschema:"Only for a separate agent: the key it was given"`
}

type finishStepInput struct {
	caller

	Step       string    `json:"step"                 jsonschema:"The step, as named when it was given"`
	Result     string    `json:"result"               jsonschema:"What the next step needs to know, or the report"`
	Conditions []run.Met `json:"conditions,omitempty" jsonschema:"How each condition of the step is met"`
}

type choosePathInput struct {
	caller

	Step        string   `json:"step"                   jsonschema:"The step, as named when it was given"`
	Path        string   `json:"path,omitempty"         jsonschema:"The path chosen"`
	Reason      string   `json:"reason"                 jsonschema:"Why, in one or two sentences for the developer"`
	Clues       []string `json:"clues,omitempty"        jsonschema:"What leads to this path"`
	Sure        bool     `json:"sure"                   jsonschema:"False when you hesitate"`
	NothingFits bool     `json:"nothing_fits,omitempty" jsonschema:"No condition fits"`
}

type askInput struct {
	caller

	Question string   `json:"question"          jsonschema:"The question, in the language of the developer"`
	Answers  []string `json:"answers,omitempty" jsonschema:"Answers to propose, the best one first"`
}

type askToRunInput struct {
	caller

	Command string `json:"command" jsonschema:"The exact command"`
	Why     string `json:"why"     jsonschema:"Why you need it, in one sentence"`
}

type sayInput struct {
	caller

	Text string `json:"text" jsonschema:"What to tell the developer"`
}

type showFileInput struct {
	caller

	Path string `json:"path" jsonschema:"The path of the file, in the project"`
}

func (a *app) tools() *mcp.Server {
	server := mcp.NewServer(&mcp.Implementation{Name: "ai-node-factory", Version: version}, nil)
	mcp.AddTool(server, &mcp.Tool{
		Name:        "open_page",
		Description: "Opens the page of AI Node Factory in the browser of the developer. Then call listen.",
	}, a.openPage)
	mcp.AddTool(server, &mcp.Tool{
		Name: "listen",
		Description: "Waits for the page, then gives what to do. It may wait for hours: that is expected. When it tells you " +
			"to end your turn, do: its answer wakes you up.",
	}, a.listen)
	mcp.AddTool(server, &mcp.Tool{
		Name:        "current_step",
		Description: "Gives the current step of the run again.",
	}, a.currentStep)
	mcp.AddTool(server, &mcp.Tool{
		Name:        "finish_step",
		Description: "Ends the current step and gives the next one. It may wait for the developer.",
	}, a.finishStep)
	mcp.AddTool(server, &mcp.Tool{
		Name:        "choose_path",
		Description: "Chooses a path at an intersection and gives the next step. It may wait for the developer.",
	}, a.choosePath)
	mcp.AddTool(server, &mcp.Tool{
		Name:        "ask",
		Description: "Asks the developer a question in the page during a run, and waits for the answer.",
	}, a.ask)
	mcp.AddTool(server, &mcp.Tool{
		Name:        "ask_to_run",
		Description: "Asks the developer to accept a command during a run, and waits for the answer.",
	}, a.askToRun)
	mcp.AddTool(server, &mcp.Tool{
		Name: "say",
		Description: "Tells the developer something in the page during a run: they read the page, not the terminal. " +
			"Use it for what matters to them, in one or two sentences.",
	}, a.say)
	mcp.AddTool(server, &mcp.Tool{
		Name: "show_file",
		Description: "Shows a file of the project to the developer in the page during a run: Markdown is laid out, web pages " +
			"are rendered, images are shown. Use it when they ask for a document. Its later changes are shown too.",
	}, a.showFile)
	mcp.AddTool(server, &mcp.Tool{
		Name: "change_workflow",
		Description: "Answers a message of the developer about a workflow, and changes this workflow. Then it waits like " +
			"listen. Without any change, the answer is only read.",
	}, a.changeWorkflow)
	return server
}

type reply = *mcp.CallToolResult

func answer(text string) (reply, any, error) {
	return &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: text}}}, nil, nil
}

// meet learns which session calls, and in which folder it works. Only the module of the plugin knows.
func (a *app) meet(c caller) error {
	if c.Agent == "" && c.Session != "" && c.Session != a.session {
		if a.session != "" {
			_ = os.Remove(markerPath(a.home, a.session))
		}
		a.session = c.Session
		if c.Folder != "" {
			a.folder = c.Folder
		}
	}
	a.lastCall = time.Now()
	if len(c.Received) == 0 {
		return nil
	}
	a.received(c.Received)
	for _, r := range slices.Clone(a.ours) {
		if err := a.replace(r.GetId(), func(r *factoryv1.Run) error {
			run.Received(r, c.Received)
			return nil
		}); err != nil {
			return err
		}
	}
	return nil
}

func (a *app) openPage(_ context.Context, _ *mcp.CallToolRequest, in struct{ caller }) (reply, any, error) {
	a.mu.Lock()
	err := errors.Join(a.meet(in.caller), a.serve())
	a.tell()
	a.mu.Unlock()
	if err != nil {
		return nil, nil, err
	}
	address := a.site.url()
	if err := a.open(address); err != nil {
		return answer("The browser did not open. Ask the developer to open " + address + " then call listen.")
	}
	return answer("The page is open. Call listen now.")
}

func (a *app) listen(ctx context.Context, req *mcp.CallToolRequest, in struct{ caller }) (reply, any, error) {
	return a.wait(ctx, req, in.caller, nil, a.everything)
}

func (a *app) currentStep(ctx context.Context, req *mcp.CallToolRequest, in currentStepInput) (reply, any, error) {
	return a.wait(ctx, req, in.caller, func() error {
		a.bind(in.Agent, in.Key)
		for _, r := range slices.Clone(a.ours) {
			if err := a.changeLocked(r.GetId(), func(r *factoryv1.Run) error {
				run.Bind(r, in.Key, in.Agent)
				return nil
			}); err != nil {
				return err
			}
		}
		return nil
	}, a.everything)
}

func (a *app) finishStep(ctx context.Context, req *mcp.CallToolRequest, in finishStepInput) (reply, any, error) {
	return a.wait(ctx, req, in.caller, func() error {
		return a.act(in.Agent, func(r *factoryv1.Run) error {
			step := run.Step(r, in.Step)
			document := step.GetClaude().GetDocument()
			missing := false
			if document != "" && run.Current(r).GetStep() == in.Step {
				missing = !a.keepVersion(r, in.Step, document)
			}
			return run.Finish(r, in.Step, in.Result, in.Conditions, missing, time.Now())
		})
	}, a.everything)
}

func (a *app) choosePath(ctx context.Context, req *mcp.CallToolRequest, in choosePathInput) (reply, any, error) {
	return a.wait(ctx, req, in.caller, func() error {
		return a.act(in.Agent, func(r *factoryv1.Run) error {
			return run.Choose(r, in.Step, run.Choice{
				Path: in.Path, Reason: in.Reason, Clues: in.Clues, Sure: in.Sure, NothingFits: in.NothingFits,
			}, time.Now())
		})
	}, a.everything)
}

func (a *app) ask(ctx context.Context, req *mcp.CallToolRequest, in askInput) (reply, any, error) {
	return a.wait(ctx, req, in.caller, func() error {
		return a.act(in.Agent, func(r *factoryv1.Run) error {
			_, err := run.AskQuestion(r, in.Agent, in.Question, in.Answers, time.Now())
			return err
		})
	}, a.pause)
}

func (a *app) askToRun(ctx context.Context, req *mcp.CallToolRequest, in askToRunInput) (reply, any, error) {
	return a.wait(ctx, req, in.caller, func() error {
		return a.act(in.Agent, func(r *factoryv1.Run) error {
			_, err := run.AskCommand(r, in.Agent, in.Command, in.Why, time.Now())
			return err
		})
	}, a.pause)
}

func (a *app) say(_ context.Context, _ *mcp.CallToolRequest, in sayInput) (reply, any, error) {
	return a.atOnce(in.caller, "Said.", func(r *factoryv1.Run) error {
		run.Say(r, in.Text, time.Now())
		return nil
	})
}

// largest is the size of the files that Claude may show: the page receives them whole.
const largest = 10 << 20

func (a *app) showFile(_ context.Context, _ *mcp.CallToolRequest, in showFileInput) (reply, any, error) {
	return a.atOnce(in.caller, "The developer has it in the page.", func(r *factoryv1.Run) error {
		file := inFolder(r.GetFolder(), in.Path)
		if !filepath.IsLocal(filepath.FromSlash(file)) {
			return run.Refusal("Only a file of the project can be shown. Copy it in the project first, if you may.")
		}
		switch info, err := os.Stat(filepath.Join(r.GetFolder(), filepath.FromSlash(file))); {
		case err != nil || !info.Mode().IsRegular():
			return run.Refusal("There is no file " + file + ".")
		case info.Size() > largest:
			return run.Refusal("This file is larger than 10 MB. Show a smaller one.")
		}
		if !a.keepVersion(r, run.Current(r).GetStep(), file) {
			return run.Refusal("The file " + file + " cannot be read.")
		}
		return nil
	})
}

// atOnce does something in the run, without waiting for anything.
func (a *app) atOnce(c caller, done string, apply func(*factoryv1.Run) error) (reply, any, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if err := a.meet(c); err != nil {
		return nil, nil, err
	}
	err := a.act(c.Agent, apply)
	if refusal, ok := errors.AsType[run.Refusal](err); ok {
		return answer(refusal.Error())
	}
	if err != nil {
		return nil, nil, err
	}
	return answer(done)
}

// act changes the run that an agent follows. The lock is held.
func (a *app) act(agent string, apply func(*factoryv1.Run) error) error {
	r := a.followed(agent)
	if r == nil {
		return run.Refusal("No run is in progress. Call listen to wait for one.")
	}
	if run.Needs(r) == run.Claude && !run.Doing(r, agent) {
		return run.Refusal("This step is done by a separate agent. Call listen to wait for it.")
	}
	return a.changeLocked(r.GetId(), apply)
}

// give is what Claude receives, or nothing when it has to wait.
type give func(agent string) (string, error)

// mail gives only the answers: Claude is in the middle of a step that it knows.
func (a *app) mail(agent string) (string, error) { return a.letters(agent, nil, nil) }

// pause gives the answers, and the messages about workflows that waited for the run to stop.
func (a *app) pause(agent string) (string, error) {
	if agent != "" {
		return a.mail(agent)
	}
	texts, ids := a.handOver()
	return a.letters(agent, texts, ids)
}

func (a *app) letters(agent string, texts, ids []string) (string, error) {
	for _, r := range slices.Clone(a.ours) {
		if len(r.GetMail()) == 0 {
			continue
		}
		if err := a.replace(r.GetId(), func(r *factoryv1.Run) error {
			more, names := run.Collect(r, agent)
			texts, ids = append(texts, more...), append(ids, names...)
			return nil
		}); err != nil {
			return "", err
		}
	}
	if len(texts) == 0 {
		return "", nil
	}
	return strings.Join(texts, "\n\n") + "\n\n(In your next call to ai-node-factory, give received: [\"" +
		strings.Join(ids, "\", \"") + "\"].)", nil
}

// everything gives the answers, then the message to answer or the step to do.
func (a *app) everything(agent string) (string, error) {
	text, err := a.pause(agent)
	if err != nil {
		return "", err
	}
	if q := a.toAnswer(agent); q != nil {
		about, err := a.questionText(q)
		if errors.Is(err, library.ErrNotFound) {
			return text, a.drop(func(other *question) bool { return other == q })
		}
		return strings.TrimSpace(text + "\n\n" + about), errors.Join(err, a.mark())
	}
	r := a.followed(agent)
	if r == nil || !run.Doing(r, agent) {
		return text, nil
	}
	err = a.replace(r.GetId(), func(r *factoryv1.Run) error {
		if text != "" {
			text += "\n\n"
		}
		text += run.Give(r)
		return nil
	})
	return text, err
}

// wait does something, then answers once there is something for Claude.
func (a *app) wait(
	ctx context.Context, req *mcp.CallToolRequest, c caller, first func() error, ready give,
) (reply, any, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if err := a.meet(c); err != nil {
		return nil, nil, err
	}
	refused := ""
	if first != nil {
		err := first()
		refusal, ok := errors.AsType[run.Refusal](err)
		if err != nil && !ok {
			return nil, nil, err
		}
		refused = string(refusal)
	}
	if c.Agent == "" {
		a.listening++
		defer func() {
			a.listening--
			a.lastCall = time.Now()
			if ctx.Err() != nil {
				a.lastCall = time.Time{}
			}
			a.tell()
			time.AfterFunc(silence, func() {
				a.mu.Lock()
				defer a.mu.Unlock()
				a.tell()
			})
		}()
	}
	a.tell()
	beat := time.NewTicker(heartbeat)
	defer beat.Stop()
	for progress := 1.0; ; {
		text, err := ready(c.Agent)
		if err != nil {
			return nil, nil, err
		}
		if refused != "" {
			return answer(strings.TrimSpace(refused + "\n\n" + text))
		}
		if text == "" && c.Agent != "" && !a.employs(c.Agent) {
			text = "Your work is done. End your turn now, without doing anything else."
		}
		if err := cmp.Or(ctx.Err(), a.ctx.Err()); err != nil {
			return nil, nil, err
		}
		if text != "" {
			a.tell()
			return answer(text)
		}
		changed := a.changed
		a.mu.Unlock()
		select {
		case <-changed:
		case <-ctx.Done():
		case <-a.ctx.Done():
		case <-beat.C:
			// Without a sign of life, Claude Code cuts a call that waits.
			if token := req.Params.GetProgressToken(); token != nil {
				_ = req.Session.NotifyProgress(
					ctx,
					&mcp.ProgressNotificationParams{ProgressToken: token, Progress: progress},
				)
				progress++
			}
		}
		a.mu.Lock()
	}
}

// employs tells whether a separate agent still has something to do or to wait for.
func (a *app) employs(agent string) bool {
	return slices.ContainsFunc(a.questions, func(q *question) bool { return q.agent == agent }) ||
		slices.ContainsFunc(a.ours, func(r *factoryv1.Run) bool {
			// It may only help with the step, and ask something for it.
			asks := slices.ContainsFunc(r.GetAsks(), func(q *factoryv1.Ask) bool { return q.GetAgent() == agent })
			return !run.Ended(r) && (r.GetWorker() == agent || r.GetFollower() == agent || asks)
		})
}

// inFolder gives a path from the folder of the run, with .. in front when it is outside. Links are followed, so that a
// file cannot be reached under another name.
func inFolder(folder, file string) string {
	if !filepath.IsAbs(file) {
		file = filepath.Join(folder, file)
	}
	relative, err := filepath.Rel(followLinks(folder), followLinks(file))
	if err != nil {
		return "../" + filepath.ToSlash(file)
	}
	return path.Clean(filepath.ToSlash(relative))
}

// followLinks follows the links of a path, even those that lead to a file that does not exist yet.
func followLinks(file string) string { return followSome(filepath.Clean(file), 40) }

func followSome(file string, left int) string {
	if found, err := filepath.EvalSymlinks(file); err == nil {
		return found
	}
	parent := filepath.Dir(file)
	if parent == file || left == 0 {
		return file
	}
	if target, err := os.Readlink(file); err == nil {
		if !filepath.IsAbs(target) {
			target = filepath.Join(followSome(parent, left-1), target)
		}
		return followSome(target, left-1)
	}
	return filepath.Join(followSome(parent, left), filepath.Base(file))
}

// keepVersion copies a file for the developer to read, when it changed. It tells whether the file is there.
func (a *app) keepVersion(r *factoryv1.Run, step, document string) bool {
	project, err := os.OpenRoot(r.GetFolder())
	if err != nil {
		return false
	}
	defer func() { _ = project.Close() }()
	content, err := project.ReadFile(filepath.FromSlash(document))
	if err != nil {
		return false
	}
	document = path.Clean(document)
	versions := 0
	for i, d := range r.GetDocuments() {
		if d.GetPath() != document {
			// Copies are numbered by file, then by version.
			continue
		}
		versions = len(d.GetVersions())
		last, err := a.disk.ReadCopy(r.GetId(), d.GetVersions()[versions-1].GetCopy())
		if err == nil && string(last) == string(content) {
			return true
		}
		copied := fmt.Sprintf("%d-%d", i, versions)
		if a.disk.SaveCopy(r.GetId(), copied, content) == nil {
			run.Wrote(r, step, document, copied, time.Now())
		}
		return true
	}
	copied := fmt.Sprintf("%d-%d", len(r.GetDocuments()), versions)
	if a.disk.SaveCopy(r.GetId(), copied, content) == nil {
		run.Wrote(r, step, document, copied, time.Now())
	}
	return true
}
