// Package library keeps the workflows of the machine, one file each, shared by every session.
package library

import (
	"crypto/rand"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/gofrs/flock"
	"google.golang.org/protobuf/proto"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/workflow"
)

const retryDelay = 2 * time.Second

// ErrNotFound is returned for a workflow that does not exist, or no longer does.
var ErrNotFound = errors.New("workflow not found")

// errChanged means that another session saved the workflow since it was opened here.
var errChanged = errors.New("changed in another session")

// Library gives the workflows to one session. Other sessions have their own, on the same folder.
type Library struct {
	folder *os.Root
	// lock is held while a file is checked then replaced, so that two sessions never do it at once.
	lock *flock.Flock

	mu      sync.Mutex
	opened  map[string]*opened
	onDisk  map[string]onDisk
	changed chan struct{}
	closed  bool
	// version is the last one given to a workflow.
	version uint32
}

// opened is a workflow as this session sees it.
type opened struct {
	now *factoryv1.Workflow
	// revision is the one of the file that `now` comes from.
	revision int
	state    factoryv1.SaveState
	retrying bool
	// toAccept holds the keys of the commands that the developer did not write and has not accepted yet.
	toAccept []string
	// past and future are the versions that undo and redo give back, the closest one last.
	past, future []*factoryv1.Workflow
	// gesture is the one that the last change is part of.
	gesture string
	// version goes up at each change, and is never given twice.
	version uint32
	// watched counts the pages that show it: its content only changes under their eyes when they ask for it.
	watched int
}

// onDisk is a file already read.
type onDisk struct {
	at   time.Time
	size int64
	file file
	now  *factoryv1.Workflow
}

// file is what is on the disk.
type file struct {
	// Revision goes up at each save. A session only replaces the revision it knows.
	Revision int             `json:"revision"`
	Workflow json.RawMessage `json:"workflow"`
	ToAccept []string        `json:"toAccept,omitempty"`
}

// Open gives the workflows kept in a folder, which is created if needed.
func Open(folder string) (*Library, error) {
	if err := os.MkdirAll(filepath.Dir(folder), 0o700); err != nil {
		return nil, err
	}
	first := os.Mkdir(folder, 0o700)
	if first != nil && !errors.Is(first, fs.ErrExist) {
		return nil, first
	}
	root, err := os.OpenRoot(folder)
	if err != nil {
		return nil, err
	}
	l := &Library{
		folder:  root,
		lock:    flock.New(filepath.Join(folder, ".lock")),
		opened:  map[string]*opened{},
		onDisk:  map[string]onDisk{},
		changed: make(chan struct{}),
	}
	if first == nil {
		return l, l.addExamples()
	}
	return l, l.emptyBin()
}

//go:embed examples
var examples embed.FS

// addExamples gives the workflows of the first start on a machine.
func (l *Library) addExamples() error {
	names, err := fs.Glob(examples, "examples/*.json")
	if err != nil {
		return err
	}
	for _, name := range names {
		content, err := examples.ReadFile(name)
		if err != nil {
			return err
		}
		w, err := workflow.Parse(content)
		if err != nil {
			return err
		}
		if _, err := l.add(w, nil); err != nil {
			return err
		}
	}
	return nil
}

// Close stops trying to save.
func (l *Library) Close() error {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.closed = true
	return errors.Join(l.lock.Close(), l.folder.Close())
}

// View is what the page shows of a workflow. It must not be modified.
type View struct {
	Workflow *factoryv1.Workflow
	Problems []*factoryv1.Problem
	State    factoryv1.SaveState
	// Version goes up at each change.
	Version          uint32
	CanUndo, CanRedo bool
}

// Get gives a workflow, and a channel closed at the next change of any workflow in this session.
func (l *Library) Get(id string) (View, <-chan struct{}, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	o, err := l.open(id)
	if err != nil {
		return View{}, nil, err
	}
	return View{
		Workflow: o.now, Problems: workflow.Problems(o.now, l.find), State: o.state,
		Version: o.version, CanUndo: len(o.past) > 0, CanRedo: len(o.future) > 0,
	}, l.changed, nil
}

// Watch keeps the version of this session while a page shows it, until stop is called.
func (l *Library) Watch(id string) (stop func(), err error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.forget(id)
	o, err := l.open(id)
	if err != nil {
		return nil, err
	}
	o.watched++
	return func() {
		l.mu.Lock()
		defer l.mu.Unlock()
		if o := l.opened[id]; o != nil {
			o.watched--
			if o.watched == 0 {
				// The editor was left.
				o.past, o.future = nil, nil
			}
			l.forget(id)
		}
	}, nil
}

// forget lets the version of another session replace this one, when nothing would be lost.
func (l *Library) forget(id string) {
	if o := l.opened[id]; o != nil && o.watched <= 0 && o.state == factoryv1.SaveState_SAVE_STATE_SAVED {
		delete(l.opened, id)
	}
}

// List gives every workflow, in the order of their names, and a channel closed at the next change in this session.
func (l *Library) List() ([]View, <-chan struct{}, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	names, err := fs.Glob(l.folder.FS(), "*.json")
	if err != nil {
		return nil, nil, err
	}
	var all []View
	for _, name := range names {
		// A damaged file only hides its own workflow.
		if w := l.find(strings.TrimSuffix(name, ".json")); w != nil {
			all = append(all, View{Workflow: w, Problems: workflow.Problems(w, l.find)})
		}
	}
	slices.SortStableFunc(all, func(a, b View) int {
		return strings.Compare(strings.ToLower(a.Workflow.GetName()), strings.ToLower(b.Workflow.GetName()))
	})
	return all, l.changed, nil
}

// Find gives the workflow as it is now, nil when it does not exist, with what keeps it from being started.
func (l *Library) Find(id string) (*factoryv1.Workflow, []*factoryv1.Problem) {
	l.mu.Lock()
	defer l.mu.Unlock()
	w := l.find(id)
	if w == nil {
		return nil, nil
	}
	return w, workflow.Problems(w, l.find)
}

// Modified tells when the folder last changed, whichever session did it.
func (l *Library) Modified() (time.Time, error) {
	info, err := l.folder.Stat(".")
	if err != nil {
		return time.Time{}, err
	}
	return info.ModTime(), nil
}

// find reads the workflows that this session did not open from the disk. The lock is held.
func (l *Library) find(id string) *factoryv1.Workflow {
	if o := l.opened[id]; o != nil {
		return o.now
	}
	w, _, err := l.read(id)
	if err != nil {
		return nil
	}
	return w
}

func (l *Library) open(id string) (*opened, error) {
	if o := l.opened[id]; o != nil {
		return o, nil
	}
	w, revision, err := l.read(id)
	if err != nil {
		return nil, err
	}
	o := &opened{
		now: w, revision: revision, state: factoryv1.SaveState_SAVE_STATE_SAVED, toAccept: l.onDisk[id].file.ToAccept,
		version: l.version,
	}
	l.opened[id] = o
	return o, nil
}

// Edit changes a workflow and saves it. A change that is refused leaves the workflow as it was; one that cannot be
// saved is kept, and State says so.
func (l *Library) Edit(id string, change func(*factoryv1.Workflow) error) error {
	_, err := l.EditInGesture(id, "", change)
	return err
}

// EditInGesture is Edit for a change that is undone with the others of the same gesture. It gives the version that has
// the change.
func (l *Library) EditInGesture(id, gesture string, change func(*factoryv1.Workflow) error) (uint32, error) {
	return l.edit(id, gesture, change, false)
}

// EditForClaude is Edit for a change that Claude makes: its new commands are to be accepted before they run.
func (l *Library) EditForClaude(id string, change func(*factoryv1.Workflow) error) (version uint32, err error) {
	return l.edit(id, "", change, true)
}

func (l *Library) edit(
	id, gesture string, change func(*factoryv1.Workflow) error, byClaude bool,
) (version uint32, err error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	o, err := l.open(id)
	if err != nil {
		return 0, err
	}
	next := proto.CloneOf(o.now)
	if err := change(next); err != nil {
		return 0, err
	}
	if err := workflow.Validate(next); err != nil {
		return 0, err
	}
	if proto.Equal(next, o.now) {
		return o.version, nil
	}
	o.toAccept = append(o.toAccept, notByDeveloper(o, next, byClaude)...)
	if gesture == "" || gesture != o.gesture {
		o.past = append(o.past, o.now)
	}
	o.gesture, o.future = gesture, nil
	o.now = next
	l.version++
	o.version = l.version
	l.save(id, o)
	return o.version, nil
}

// notByDeveloper gives the commands that a change brings, or lets run, without the developer having written them.
func notByDeveloper(o *opened, next *factoryv1.Workflow, byClaude bool) (keys []string) {
	before := workflow.Commands(o.now)
	for _, c := range workflow.Commands(next) {
		// Copied, or moved to another folder: the developer still has not accepted what it runs.
		carried := !slices.ContainsFunc(before, func(old workflow.Command) bool { return old.Key == c.Key }) &&
			slices.ContainsFunc(before, func(old workflow.Command) bool {
				return old.Runs == c.Runs && slices.Contains(o.toAccept, old.Key)
			})
		if (byClaude && !slices.Contains(before, c) || carried) &&
			!slices.Contains(o.toAccept, c.Key) && !slices.Contains(keys, c.Key) {
			keys = append(keys, c.Key)
		}
	}
	return keys
}

// Undo goes back before the last change, if there is one.
func (l *Library) Undo(id string) error {
	return l.travel(id, func(o *opened) (from, to *[]*factoryv1.Workflow) { return &o.past, &o.future })
}

// Redo makes again the last change that was undone, if there is one.
func (l *Library) Redo(id string) error {
	return l.travel(id, func(o *opened) (from, to *[]*factoryv1.Workflow) { return &o.future, &o.past })
}

func (l *Library) travel(id string, way func(*opened) (from, to *[]*factoryv1.Workflow)) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	o, err := l.open(id)
	if err != nil {
		return err
	}
	from, to := way(o)
	last := len(*from) - 1
	if last < 0 {
		return nil
	}
	*to = append(*to, o.now)
	o.now, *from = (*from)[last], (*from)[:last]
	o.gesture = ""
	l.version++
	o.version = l.version
	l.save(id, o)
	return nil
}

// save writes the workflow, and tries again later when the disk refuses. The lock is held.
func (l *Library) save(id string, o *opened) {
	err := l.write(id, o.now, o.revision, o.toAccept)
	switch {
	case err == nil:
		o.revision++
		o.state = factoryv1.SaveState_SAVE_STATE_SAVED
	case errors.Is(err, errChanged):
		o.state = factoryv1.SaveState_SAVE_STATE_CHANGED_ELSEWHERE
	default:
		o.state = factoryv1.SaveState_SAVE_STATE_NOT_SAVED
		if !o.retrying {
			o.retrying = true
			time.AfterFunc(retryDelay, func() { l.retry(id, o) })
		}
	}
	l.tell()
}

func (l *Library) retry(id string, o *opened) {
	l.mu.Lock()
	defer l.mu.Unlock()
	o.retrying = false
	if !l.closed && l.opened[id] == o && o.state == factoryv1.SaveState_SAVE_STATE_NOT_SAVED {
		l.save(id, o)
	}
}

// tell wakes those who follow a workflow. The lock is held.
func (l *Library) tell() {
	close(l.changed)
	l.changed = make(chan struct{})
}

// LoadOther gives up the changes of this session, for the version on the disk.
func (l *Library) LoadOther(id string) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.reload(id)
}

func (l *Library) reload(id string) error {
	w, revision, err := l.read(id)
	if err != nil {
		return err
	}
	watched := 0
	if o := l.opened[id]; o != nil {
		watched = o.watched
	}
	l.version++
	l.opened[id] = &opened{
		now: w, revision: revision, state: factoryv1.SaveState_SAVE_STATE_SAVED, toAccept: l.onDisk[id].file.ToAccept,
		watched: watched, version: l.version,
	}
	l.tell()
	return nil
}

// KeepAsCopy saves the version of this session as a new workflow, and gives its id.
func (l *Library) KeepAsCopy(id string) (string, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	o, err := l.open(id)
	if err != nil {
		return "", err
	}
	mine := proto.CloneOf(o.now)
	mine.Name += " (copy)"
	copied, err := l.add(mine, o.toAccept)
	if err != nil {
		return "", err
	}
	// The original may be gone: the copy is safe all the same.
	if err := l.reload(id); err != nil {
		delete(l.opened, id)
	}
	return copied, nil
}

// Import adds the workflow of a file as a new one, and gives its id.
func (l *Library) Import(content []byte) (string, error) {
	w, err := workflow.Parse(content)
	if err != nil {
		return "", err
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	var toAccept []string
	// Even those held back: a change of the settings would let them run.
	for _, c := range workflow.Commands(w) {
		if !slices.Contains(toAccept, c.Key) {
			toAccept = append(toAccept, c.Key)
		}
	}
	return l.add(w, toAccept)
}

// Export gives a workflow as a file.
func (l *Library) Export(id string) ([]byte, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	o, err := l.open(id)
	if err != nil {
		return nil, err
	}
	w := proto.CloneOf(o.now)
	w.Id = ""
	return workflow.Encode(w)
}

func (l *Library) add(w *factoryv1.Workflow, toAccept []string) (string, error) {
	w.Id = rand.Text()
	if err := l.write(w.GetId(), w, 0, toAccept); err != nil {
		return "", err
	}
	l.tell()
	return w.GetId(), nil
}

func (l *Library) read(id string) (*factoryv1.Workflow, int, error) {
	info, err := l.folder.Stat(id + ".json")
	if errors.Is(err, fs.ErrNotExist) {
		return nil, 0, ErrNotFound
	}
	if err != nil {
		return nil, 0, fmt.Errorf("read workflow %s: %w", id, err)
	}
	if known := l.onDisk[id]; known.now != nil && known.at.Equal(info.ModTime()) && known.size == info.Size() {
		return known.now, known.file.Revision, nil
	}
	content, err := l.folder.ReadFile(id + ".json")
	if err != nil {
		return nil, 0, fmt.Errorf("read workflow %s: %w", id, err)
	}
	var f file
	if err := json.Unmarshal(content, &f); err != nil {
		return nil, 0, fmt.Errorf("read workflow %s: %w", id, err)
	}
	w, err := workflow.Parse(f.Workflow)
	if err != nil {
		return nil, 0, fmt.Errorf("read workflow %s: %v", id, err)
	}
	w.Id = id
	l.onDisk[id] = onDisk{at: info.ModTime(), size: info.Size(), file: f, now: w}
	return w, f.Revision, nil
}

// write replaces the file of a workflow, provided that its revision is still the one given, 0 for a new file.
func (l *Library) write(id string, w *factoryv1.Workflow, revision int, toAccept []string) (err error) {
	encoded, err := workflow.Encode(w)
	if err != nil {
		return err
	}
	content, err := json.Marshal(file{Revision: revision + 1, Workflow: encoded, ToAccept: toAccept})
	if err != nil {
		return err
	}
	if err := l.lock.Lock(); err != nil {
		return err
	}
	defer func() { err = errors.Join(err, l.lock.Unlock()) }()
	// Read again even if its date is the same: two sessions may save within the same tick of the clock.
	delete(l.onDisk, id)
	_, onDisk, err := l.read(id)
	if err != nil && !errors.Is(err, ErrNotFound) {
		return err
	}
	if onDisk != revision {
		return errChanged
	}
	// Written aside then renamed, so that a crash never leaves half a file.
	temporary := id + ".tmp"
	if err := l.writeAll(temporary, content); err != nil {
		return err
	}
	delete(l.onDisk, id)
	return l.folder.Rename(temporary, id+".json")
}

// Create adds a workflow with a start, one step to fill in and an end.
func (l *Library) Create() (string, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.add(workflow.New(), nil)
}

const bin = ".deleted"

// Delete removes a workflow, which Restore can bring back.
func (l *Library) Delete(id string) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if err := l.folder.Mkdir(bin, 0o700); err != nil && !errors.Is(err, fs.ErrExist) {
		return err
	}
	err := l.folder.Rename(id+".json", filepath.Join(bin, id+".json"))
	if errors.Is(err, fs.ErrNotExist) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	delete(l.opened, id)
	delete(l.onDisk, id)
	l.tell()
	return nil
}

// Restore undoes Delete.
func (l *Library) Restore(id string) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	err := l.folder.Rename(filepath.Join(bin, id+".json"), id+".json")
	if errors.Is(err, fs.ErrNotExist) {
		return ErrNotFound
	}
	l.tell()
	return err
}

// emptyBin removes what was deleted more than a day ago, which no page offers to restore any more.
func (l *Library) emptyBin() error {
	names, err := fs.Glob(l.folder.FS(), bin+"/*.json")
	if err != nil {
		return err
	}
	for _, name := range names {
		if info, err := l.folder.Stat(name); err == nil && time.Since(info.ModTime()) > 24*time.Hour {
			_ = l.folder.Remove(name)
			_ = l.folder.Remove(filepath.Join(conversations, filepath.Base(name)))
		}
	}
	return nil
}

// ToAccept gives the commands that would run without asking, that the developer neither wrote nor accepted, in this
// workflow and in those it runs.
func (l *Library) ToAccept(id string) []string {
	l.mu.Lock()
	defer l.mu.Unlock()
	var all []string
	l.eachRun(id, map[string]bool{}, func(id string, w *factoryv1.Workflow) {
		waiting := l.onDisk[id].file.ToAccept
		if o := l.opened[id]; o != nil {
			waiting = o.toAccept
		}
		for _, c := range workflow.Commands(w) {
			if c.Free && slices.Contains(waiting, c.Key) && !slices.Contains(all, c.Text) {
				all = append(all, c.Text)
			}
		}
	})
	return all
}

// Accept lets the commands given run from now on.
func (l *Library) Accept(id string, commands []string) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	var failed error
	l.eachRun(id, map[string]bool{}, func(id string, w *factoryv1.Workflow) {
		o, err := l.open(id)
		if err != nil {
			failed = errors.Join(failed, err)
			return
		}
		all := workflow.Commands(w)
		left := slices.DeleteFunc(slices.Clone(o.toAccept), func(key string) bool {
			return slices.ContainsFunc(all, func(c workflow.Command) bool {
				return c.Free && c.Key == key && slices.Contains(commands, c.Text)
			})
		})
		if len(left) != len(o.toAccept) {
			o.toAccept = left
			l.save(id, o)
		}
	})
	return failed
}

func (l *Library) eachRun(id string, seen map[string]bool, do func(id string, w *factoryv1.Workflow)) {
	w := l.find(id)
	if w == nil || seen[id] {
		return
	}
	seen[id] = true
	do(id, w)
	for _, s := range w.GetSteps() {
		if next := s.GetRunWorkflow().GetWorkflowId(); next != "" {
			l.eachRun(next, seen, do)
		}
	}
}

func (l *Library) writeAll(name string, content []byte) error {
	f, err := l.folder.OpenFile(name, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	_, err = f.Write(content)
	return errors.Join(err, f.Sync(), f.Close())
}
