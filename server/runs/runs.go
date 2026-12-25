// Package runs keeps the runs on the disk, one file each, and tells which session follows each of them.
package runs

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/gofrs/flock"
	"google.golang.org/protobuf/encoding/protojson"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
)

const bin = ".deleted"

// ErrNotFound is returned for a run that does not exist, or no longer does.
var ErrNotFound = errors.New("run not found")

// ErrTaken is returned for a run that another session follows.
var ErrTaken = errors.New("another session follows this run")

// Folder holds the runs of every session. It is not safe for concurrent use.
type Folder struct {
	files *os.Root
	path  string
	owner string
	// alive is held as long as this session lives: the system frees it even when the session is killed.
	alive *flock.Flock
	read  map[string]known
}

type known struct {
	at   time.Time
	size int64
	run  *factoryv1.Run
}

// Open gives the runs to the session named owner.
func Open(path, owner string) (*Folder, error) {
	if err := os.MkdirAll(filepath.Join(path, bin), 0o700); err != nil {
		return nil, err
	}
	files, err := os.OpenRoot(path)
	if err != nil {
		return nil, err
	}
	f := &Folder{files: files, path: path, owner: owner, read: map[string]known{}}
	f.alive = flock.New(f.ownerPath(owner))
	if _, err := f.alive.TryLock(); err != nil {
		return nil, err
	}
	f.emptyBin()
	return f, nil
}

func (f *Folder) ownerPath(owner string) string {
	return filepath.Join(f.path, "."+filepath.Base(owner)+".session")
}

// Close frees the runs of this session for another one.
func (f *Folder) Close() error {
	err := f.alive.Close()
	_ = os.Remove(f.ownerPath(f.owner))
	return errors.Join(err, f.files.Close())
}

// emptyBin removes what was deleted more than a day ago, and the marks of the sessions that were killed.
func (f *Folder) emptyBin() {
	old, _ := fs.Glob(f.files.FS(), bin+"/*")
	for _, name := range old {
		if info, err := f.files.Stat(name); err == nil && time.Since(info.ModTime()) > 24*time.Hour {
			_ = f.files.RemoveAll(name)
		}
	}
	marks, _ := fs.Glob(f.files.FS(), ".*.session")
	for _, name := range marks {
		if owner := strings.TrimSuffix(name[1:], ".session"); !f.Alive(owner) {
			_ = f.files.Remove(name)
		}
	}
}

// Alive tells whether a session still follows its runs.
func (f *Folder) Alive(owner string) bool {
	if owner == f.owner {
		return true
	}
	if _, err := os.Stat(f.ownerPath(owner)); err != nil {
		return false
	}
	other := flock.New(f.ownerPath(owner))
	free, err := other.TryLock()
	_ = other.Close()
	return err == nil && !free
}

// Save replaces the file of a run.
func (f *Folder) Save(r *factoryv1.Run) error {
	content, err := protojson.Marshal(r)
	if err != nil {
		return err
	}
	// Written aside then renamed, so that a crash never leaves half a file.
	temporary := r.GetId() + ".tmp"
	if err := f.files.WriteFile(temporary, content, 0o600); err != nil {
		return err
	}
	return f.files.Rename(temporary, r.GetId()+".json")
}

// List gives every run on the disk. They must not be modified.
func (f *Folder) List() ([]*factoryv1.Run, error) {
	names, err := fs.Glob(f.files.FS(), "*.json")
	if err != nil {
		return nil, err
	}
	var all []*factoryv1.Run
	for _, name := range names {
		// A damaged file only hides its own run.
		if r, err := f.Load(strings.TrimSuffix(name, ".json")); err == nil {
			all = append(all, r)
		}
	}
	return all, nil
}

// Load reads a run, which must not be modified.
func (f *Folder) Load(id string) (*factoryv1.Run, error) {
	name := id + ".json"
	info, err := f.files.Stat(name)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("read run %s: %w", id, err)
	}
	if k := f.read[id]; k.run != nil && k.at.Equal(info.ModTime()) && k.size == info.Size() {
		return k.run, nil
	}
	content, err := f.files.ReadFile(name)
	if err != nil {
		return nil, fmt.Errorf("read run %s: %w", id, err)
	}
	r := &factoryv1.Run{}
	if err := protojson.Unmarshal(content, r); err != nil {
		return nil, fmt.Errorf("read run %s: %w", id, err)
	}
	f.read[id] = known{info.ModTime(), info.Size(), r}
	return r, nil
}

// Take makes this session follow a run whose session is over. change is applied before it is saved.
func (f *Folder) Take(id string, change func(*factoryv1.Run)) (*factoryv1.Run, error) {
	taking := flock.New(filepath.Join(f.path, ".taking"))
	if err := taking.Lock(); err != nil {
		return nil, err
	}
	defer func() { _ = taking.Close() }()
	delete(f.read, id)
	r, err := f.Load(id)
	if err != nil {
		return nil, err
	}
	if r.GetOwner() != f.owner && f.Alive(r.GetOwner()) {
		return nil, ErrTaken
	}
	delete(f.read, id)
	r.Owner = f.owner
	change(r)
	return r, f.Save(r)
}

// Delete removes a run and its copies of files, which Restore can bring back.
func (f *Folder) Delete(id string) error {
	return f.move(id, "", bin+"/")
}

// Restore undoes Delete.
func (f *Folder) Restore(id string) error {
	return f.move(id, bin+"/", "")
}

func (f *Folder) move(id, from, to string) error {
	if err := f.files.Rename(from+id, to+id); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	err := f.files.Rename(from+id+".json", to+id+".json")
	if errors.Is(err, fs.ErrNotExist) {
		return ErrNotFound
	}
	return err
}

// SaveCopy keeps a version of a file with its run.
func (f *Folder) SaveCopy(id, name string, content []byte) error {
	if err := f.files.Mkdir(id, 0o700); err != nil && !errors.Is(err, fs.ErrExist) {
		return err
	}
	return f.files.WriteFile(id+"/"+name, content, 0o600)
}

// ReadCopy gives a version kept with its run.
func (f *Folder) ReadCopy(id, name string) ([]byte, error) {
	return f.files.ReadFile(id + "/" + name)
}

// Modified tells when the folder last changed, whichever session did it.
func (f *Folder) Modified() (time.Time, error) {
	info, err := f.files.Stat(".")
	if err != nil {
		return time.Time{}, err
	}
	return info.ModTime(), nil
}

// Owner is the name of this session.
func (f *Folder) Owner() string { return f.owner }
