package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"time"

	"google.golang.org/protobuf/encoding/protojson"

	"github.com/gofrs/flock"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
)

// settings keeps what is common to every session: how the page is arranged, and the draft of each folder.
type settings struct {
	path string
	at   time.Time
	now  settingsFile
}

type settingsFile struct {
	Arrangement json.RawMessage         `json:"arrangement,omitempty"`
	Drafts      map[string]*draftOfFile `json:"drafts,omitempty"`
}

type draftOfFile struct {
	Request  string `json:"request,omitempty"`
	Workflow string `json:"workflow,omitempty"`
}

func openSettings(path string) *settings {
	s := &settings{path: path}
	s.read()
	return s
}

// read takes what another session may have saved. A file that cannot be read counts as no settings.
func (s *settings) read() {
	info, err := os.Stat(s.path)
	if err != nil || info.ModTime().Equal(s.at) {
		return
	}
	content, err := os.ReadFile(s.path)
	if err != nil {
		return
	}
	var now settingsFile
	if json.Unmarshal(content, &now) == nil {
		s.now, s.at = now, info.ModTime()
	}
}

func (s *settings) change(apply func(*settingsFile)) error {
	lock := flock.New(s.path + ".lock")
	if err := lock.Lock(); err != nil {
		return err
	}
	defer func() { _ = lock.Close() }()
	s.at = time.Time{}
	s.read()
	if s.now.Drafts == nil {
		s.now.Drafts = map[string]*draftOfFile{}
	}
	apply(&s.now)
	return writeJSON(s.path, s.now)
}

func (s *settings) arrangement() *factoryv1.Arrangement {
	s.read()
	a := &factoryv1.Arrangement{}
	if len(s.now.Arrangement) > 0 {
		_ = protojson.Unmarshal(s.now.Arrangement, a)
	}
	return a
}

func (s *settings) draft(folder string) draftOfFile {
	s.read()
	if d := s.now.Drafts[folder]; d != nil {
		return *d
	}
	return draftOfFile{}
}

// writeJSON replaces a file at once, so that nobody reads half of it.
func writeJSON(path string, value any) error {
	data, err := json.Marshal(value)
	if err != nil {
		return err
	}
	aside, err := os.CreateTemp(filepath.Dir(path), "."+filepath.Base(path))
	if err != nil {
		return err
	}
	defer func() { _ = os.Remove(aside.Name()) }()
	if _, err := aside.Write(data); err != nil {
		_ = aside.Close()
		return err
	}
	if err := aside.Close(); err != nil {
		return err
	}
	return os.Rename(aside.Name(), path)
}
