// Package library keeps the workflows of the machine, one file each, shared by every session.
package library

import (
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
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
	changed chan struct{}
	closed  bool
}

// opened is a workflow as this session sees it.
type opened struct {
	now *factoryv1.Workflow
	// revision is the one of the file that `now` comes from.
	revision int
	state    factoryv1.SaveState
	retrying bool
}

// file is what is on the disk.
type file struct {
	// Revision goes up at each save. A session only replaces the revision it knows.
	Revision int             `json:"revision"`
	Workflow json.RawMessage `json:"workflow"`
}

// Open gives the workflows kept in a folder, which is created if needed.
func Open(folder string) (*Library, error) {
	if err := os.MkdirAll(folder, 0o700); err != nil {
		return nil, err
	}
	root, err := os.OpenRoot(folder)
	if err != nil {
		return nil, err
	}
	return &Library{
		folder:  root,
		lock:    flock.New(filepath.Join(folder, ".lock")),
		opened:  map[string]*opened{},
		changed: make(chan struct{}),
	}, nil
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
}

// Get gives a workflow, and a channel closed at the next change of any workflow in this session.
func (l *Library) Get(id string) (View, <-chan struct{}, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	o, err := l.open(id)
	if err != nil {
		return View{}, nil, err
	}
	return View{Workflow: o.now, Problems: workflow.Problems(o.now, l.find), State: o.state}, l.changed, nil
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
	o := &opened{now: w, revision: revision, state: factoryv1.SaveState_SAVE_STATE_SAVED}
	l.opened[id] = o
	return o, nil
}

// Edit changes a workflow and saves it. A change that is refused leaves the workflow as it was; one that cannot be
// saved is kept, and State says so.
func (l *Library) Edit(id string, change func(*factoryv1.Workflow) error) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	o, err := l.open(id)
	if err != nil {
		return err
	}
	next := proto.CloneOf(o.now)
	if err := change(next); err != nil {
		return err
	}
	if err := workflow.Validate(next); err != nil {
		return err
	}
	if proto.Equal(next, o.now) {
		return nil
	}
	o.now = next
	l.save(id, o)
	return nil
}

// save writes the workflow, and tries again later when the disk refuses. The lock is held.
func (l *Library) save(id string, o *opened) {
	err := l.write(id, o.now, o.revision)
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
	l.opened[id] = &opened{now: w, revision: revision, state: factoryv1.SaveState_SAVE_STATE_SAVED}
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
	copied, err := l.add(mine)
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
	return l.add(w)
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

func (l *Library) add(w *factoryv1.Workflow) (string, error) {
	w.Id = rand.Text()
	if err := l.write(w.GetId(), w, 0); err != nil {
		return "", err
	}
	l.tell()
	return w.GetId(), nil
}

func (l *Library) read(id string) (*factoryv1.Workflow, int, error) {
	content, err := l.folder.ReadFile(id + ".json")
	if errors.Is(err, fs.ErrNotExist) {
		return nil, 0, ErrNotFound
	}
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
	return w, f.Revision, nil
}

// write replaces the file of a workflow, provided that its revision is still the one given, 0 for a new file.
func (l *Library) write(id string, w *factoryv1.Workflow, revision int) (err error) {
	encoded, err := workflow.Encode(w)
	if err != nil {
		return err
	}
	content, err := json.Marshal(file{Revision: revision + 1, Workflow: encoded})
	if err != nil {
		return err
	}
	if err := l.lock.Lock(); err != nil {
		return err
	}
	defer func() { err = errors.Join(err, l.lock.Unlock()) }()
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
	return l.folder.Rename(temporary, id+".json")
}

func (l *Library) writeAll(name string, content []byte) error {
	f, err := l.folder.OpenFile(name, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	_, err = f.Write(content)
	return errors.Join(err, f.Sync(), f.Close())
}
