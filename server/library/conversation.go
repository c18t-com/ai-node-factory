package library

import (
	"errors"
	"fmt"
	"io/fs"
	"path/filepath"

	"google.golang.org/protobuf/encoding/protojson"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
)

// conversations are beside the workflows, so that no export can hold them and that undoing leaves them alone.
const conversations = ".conversations"

// Conversation gives what was said about a workflow.
func (l *Library) Conversation(id string) ([]*factoryv1.Message, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.conversation(id)
}

func (l *Library) conversation(id string) ([]*factoryv1.Message, error) {
	content, err := l.folder.ReadFile(filepath.Join(conversations, id+".json"))
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("read conversation %s: %w", id, err)
	}
	var said factoryv1.Conversation
	if err := protojson.Unmarshal(content, &said); err != nil {
		return nil, fmt.Errorf("read conversation %s: %w", id, err)
	}
	return said.GetMessages(), nil
}

// Say adds a message to the conversation of a workflow.
func (l *Library) Say(id string, m *factoryv1.Message) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	before, err := l.conversation(id)
	if err != nil {
		return err
	}
	content, err := protojson.Marshal(&factoryv1.Conversation{Messages: append(before, m)})
	if err != nil {
		return err
	}
	if err := l.folder.Mkdir(conversations, 0o700); err != nil && !errors.Is(err, fs.ErrExist) {
		return err
	}
	name := filepath.Join(conversations, id)
	if err := l.writeAll(name+".tmp", content); err != nil {
		return err
	}
	return l.folder.Rename(name+".tmp", name+".json")
}
