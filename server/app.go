package main

import (
	"context"
	"crypto/rand"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"google.golang.org/protobuf/proto"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/library"
	"github.com/c18t-com/ai-node-factory/server/run"
	"github.com/c18t-com/ai-node-factory/server/runs"
)

const (
	// silence is how long Claude may be between two calls before the page says that it does not listen any more.
	silence = 10 * time.Second
	// refresh is how often the folders are looked at, for what other sessions did.
	refresh = time.Second
)

// app is the server of one session: it holds the truth about its runs, and the page and Claude only talk to it.
type app struct {
	home    string
	library *library.Library
	open    func(address string) error

	mu       sync.Mutex
	disk     *runs.Folder
	settings *settings
	// ours are the runs that this session follows, oldest first. They are replaced at each change, never modified.
	ours    []*factoryv1.Run
	changed chan struct{}
	// questions are the messages about workflows that Claude has not answered, oldest first.
	questions []*question
	// answered is the version of each workflow that the last answer left.
	answered map[string]uint32

	session string
	folder  string
	site    *site
	// listening counts the calls of the session itself that wait.
	listening int
	lastCall  time.Time
	// inTerminal says, by run, what Claude Code asks in the terminal.
	inTerminal map[string]string
	// checks holds the commands under way, by visit.
	checks map[string]context.CancelFunc
	// minute is the unit of the time limits of the commands.
	minute time.Duration
	// neighbors are the other sessions of the machine that have a page.
	neighbors []*sessionFile
	// told is what this session last said of itself to the others.
	told *factoryv1.SessionLine
	// quit ends the program, once leaving is true.
	quit    context.CancelFunc
	leaving bool
	ctx     context.Context
	stop    context.CancelFunc
	work    sync.WaitGroup
}

func newApp(home string, open func(address string) error) (*app, error) {
	workflows, err := library.Open(filepath.Join(home, "workflows"))
	if err != nil {
		return nil, err
	}
	disk, err := runs.Open(filepath.Join(home, "runs"), rand.Text())
	if err != nil {
		return nil, err
	}
	for _, name := range []string{"sessions", "pages"} {
		if err := os.MkdirAll(filepath.Join(home, name), 0o700); err != nil {
			return nil, err
		}
	}
	folder, err := os.Getwd()
	if err != nil {
		return nil, err
	}
	a := &app{
		home:     home,
		library:  workflows,
		open:     open,
		disk:     disk,
		folder:   folder,
		settings: openSettings(filepath.Join(home, "settings.json")),
		changed: make(
			chan struct{},
		),
		answered:   map[string]uint32{},
		inTerminal: map[string]string{},
		checks:     map[string]context.CancelFunc{},
		minute:     time.Minute,
	}
	a.ctx, a.stop = context.WithCancel(context.Background())
	return a, nil
}

// close ends the session: its runs stay on the disk, for another one to take.
func (a *app) close() error {
	a.stop()
	a.mu.Lock()
	// Stopped during a step, its mark stays: the hooks then hold Claude back until the developer writes.
	if a.session != "" && (!a.leaving || !a.busy()) {
		_ = os.Remove(markerPath(a.home, a.session))
	}
	_ = os.Remove(a.sessionPath(a.disk.Owner()))
	served := a.site
	a.mu.Unlock()
	var site error
	if served != nil {
		site = served.close()
	}
	a.work.Wait()
	return errors.Join(site, a.library.Close(), a.disk.Close())
}

// tell wakes the pages and the calls that wait. The lock is held.
func (a *app) tell() {
	close(a.changed)
	a.changed = make(chan struct{})
}

func (a *app) watchFolders() {
	tick := time.NewTicker(refresh)
	defer tick.Stop()
	var last [2]time.Time
	alive := ""
	for {
		a.mu.Lock()
		if a.meetOthers() {
			a.tell()
		}
		workflows, _ := a.library.Modified()
		saved, _ := a.disk.Modified()
		now := [2]time.Time{workflows, saved}
		living := a.livingOthers()
		if now != last || living != alive {
			a.tell()
		}
		last, alive = now, living
		a.mu.Unlock()
		select {
		case <-a.ctx.Done():
			return
		case <-tick.C:
		}
	}
}

// livingOthers names the other sessions that follow a run, so that the end of one of them is noticed.
func (a *app) livingOthers() string {
	all, _ := a.disk.List()
	var names strings.Builder
	for _, r := range all {
		if !run.Ended(r) && a.disk.Alive(r.GetOwner()) {
			names.WriteString(r.GetId())
		}
	}
	return names.String()
}

func (a *app) find(id string) *factoryv1.Run {
	for _, r := range a.ours {
		if r.GetId() == id {
			return r
		}
	}
	return nil
}

var errNotOurs = errors.New("this session does not follow the run")

// change applies something to a run of this session. The run is as it was when it is refused or cannot be saved.
func (a *app) change(id string, apply func(*factoryv1.Run) error) error {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.changeLocked(id, apply)
}

func (a *app) changeLocked(id string, apply func(*factoryv1.Run) error) error {
	if err := a.replace(id, apply); err != nil {
		return err
	}
	return a.settle()
}

func (a *app) replace(id string, apply func(*factoryv1.Run) error) error {
	i := slices.IndexFunc(a.ours, func(r *factoryv1.Run) bool { return r.GetId() == id })
	if i < 0 {
		return errNotOurs
	}
	next := proto.CloneOf(a.ours[i])
	if err := apply(next); err != nil {
		return err
	}
	if proto.Equal(next, a.ours[i]) {
		return nil
	}
	if err := a.disk.Save(next); err != nil {
		return err
	}
	ended := run.Ended(next) && !run.Ended(a.ours[i])
	a.ours[i] = next
	if ended && !next.GetAlone() {
		return a.nextInLine()
	}
	return nil
}

// active is the run that the session itself follows: the last one started by a chain of steps that wait.
func (a *app) active() *factoryv1.Run {
	for _, r := range a.ours {
		if !run.Ended(r) && !r.GetQueued() && !r.GetAlone() && r.GetPause() == factoryv1.Pause_PAUSE_UNSPECIFIED &&
			a.childOf(r) == nil {
			return r
		}
	}
	return nil
}

// childOf is the run that a step waits for, if it has not ended.
func (a *app) childOf(r *factoryv1.Run) *factoryv1.Run {
	if child := a.find(run.Current(r).GetChild()); child != nil && !run.Ended(child) && !child.GetAlone() {
		return child
	}
	return nil
}

// followed is the run that the hooks and the tools of an agent are about: its own, or the one of the session.
func (a *app) followed(agent string) *factoryv1.Run {
	if agent != "" {
		for _, r := range a.ours {
			if !run.Ended(r) && (r.GetWorker() == agent || r.GetFollower() == agent) && a.childOf(r) == nil {
				return r
			}
		}
	}
	if r := a.active(); r != nil {
		return r
	}
	for _, r := range slices.Backward(a.ours) {
		if !run.Ended(r) && !r.GetQueued() && !r.GetAlone() && a.childOf(r) == nil {
			return r
		}
	}
	return nil
}

func (a *app) nextInLine() error {
	if a.active() != nil {
		return nil
	}
	for _, r := range a.ours {
		if r.GetQueued() && !run.Ended(r) {
			return a.replace(r.GetId(), a.begin)
		}
	}
	return nil
}

// begin gives its turn to a run, which may have started before being put aside.
func (a *app) begin(r *factoryv1.Run) error {
	if run.Current(r) == nil {
		run.Begin(r, time.Now())
		return nil
	}
	r.Queued = false
	return nil
}

// start adds a run. It begins at once, unless another one has its turn.
func (a *app) start(r *factoryv1.Run) error {
	r.Owner = a.disk.Owner()
	busy := !r.GetAlone() && r.GetParent() == "" && slices.ContainsFunc(a.ours, func(other *factoryv1.Run) bool {
		return !run.Ended(other) && !other.GetAlone()
	})
	if !busy {
		run.Begin(r, time.Now())
	}
	if err := a.disk.Save(r); err != nil {
		return err
	}
	a.ours = append(a.ours, r)
	return nil
}

// settle does what the runs wait for from the system: commands to run, other workflows to start.
func (a *app) settle() error {
	defer a.tell()
	for again := true; again; {
		again = false
		for _, r := range slices.Clone(a.ours) {
			if run.Needs(r) != run.Child {
				continue
			}
			moved, err := a.followChild(r)
			if err != nil {
				return err
			}
			again = again || moved
		}
	}
	a.runChecks()
	return a.mark()
}

func (a *app) followChild(r *factoryv1.Run) (moved bool, err error) {
	id := run.Current(r).GetChild()
	if id == "" {
		return true, a.startChild(r)
	}
	child := a.find(id)
	if child != nil && !run.Ended(child) {
		return false, nil
	}
	return true, a.replace(r.GetId(), func(r *factoryv1.Run) error {
		if child == nil {
			run.ChildFailed(r, "Its run was deleted.", time.Now())
		} else {
			run.ChildEnded(r, child, time.Now())
		}
		return nil
	})
}

func (a *app) startChild(r *factoryv1.Run) error {
	step := run.Step(r, run.Current(r).GetStep()).GetRunWorkflow()
	w, problems := a.library.Find(step.GetWorkflowId())
	why := ""
	switch {
	case w == nil:
		why = "It no longer exists."
	case len(problems) > 0:
		why = "It is not complete: " + problems[0].GetText() + "."
	case len(a.library.ToAccept(w.GetId())) > 0:
		why = "It has commands that you have not accepted yet: start it once from home."
	}
	if why != "" {
		return a.replace(r.GetId(), func(r *factoryv1.Run) error {
			run.ChildFailed(r, why, time.Now())
			return nil
		})
	}
	request := step.GetRequest()
	if request == "" {
		request = r.GetRequest()
	}
	child := run.Start(w, request, r.GetFolder(), time.Now())
	if err := a.replace(r.GetId(), func(r *factoryv1.Run) error {
		run.ChildStarted(r, child, time.Now())
		return nil
	}); err != nil {
		return err
	}
	return a.start(child)
}

// mark tells the hooks whether a run is in progress, or a message being answered.
func (a *app) mark() error {
	if a.session == "" || a.site == nil {
		return nil
	}
	path := markerPath(a.home, a.session)
	if a.followed("") != nil || slices.ContainsFunc(a.questions, func(q *question) bool { return q.given }) ||
		slices.ContainsFunc(a.ours, func(r *factoryv1.Run) bool { return !run.Ended(r) && !r.GetQueued() }) {
		return writeJSON(path, marker{Address: a.site.address, Secret: a.site.hookSecret})
	}
	if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return nil
}
