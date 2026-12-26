package main

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/run"
)

// sessionFile is what a session with a page tells the others about itself.
type sessionFile struct {
	marker

	Line json.RawMessage `json:"line"`
	line *factoryv1.SessionLine
}

func (a *app) sessionPath(owner string) string {
	return filepath.Join(a.home, "pages", filepath.Base(owner)+".json")
}

// meetOthers tells the other sessions what this one is on, and says whether something changed for one of them. The lock
// is held.
func (a *app) meetOthers() bool {
	if line := a.sessionLine(); !a.leaving && !proto.Equal(line, a.told) {
		content, err := protojson.Marshal(line)
		if err == nil {
			err = writeJSON(a.sessionPath(line.GetId()), sessionFile{
				Address: a.site.address, Secret: a.site.hookSecret, Line: content,
			})
		}
		// Tried again at the next look.
		if err == nil {
			a.told = line
		}
	}
	before := a.neighbors
	a.neighbors = a.readOthers()
	return !slices.EqualFunc(before, a.neighbors, func(x, y *sessionFile) bool { return proto.Equal(x.line, y.line) })
}

func (a *app) readOthers() []*sessionFile {
	files, _ := filepath.Glob(a.sessionPath("*"))
	var all []*sessionFile
	for _, path := range files {
		owner := strings.TrimSuffix(filepath.Base(path), ".json")
		if owner == a.disk.Owner() {
			continue
		}
		if !a.disk.Alive(owner) {
			_ = os.Remove(path)
			continue
		}
		content, err := os.ReadFile(path)
		if err != nil {
			continue
		}
		s := &sessionFile{line: &factoryv1.SessionLine{}}
		// A damaged file only hides its own session.
		if json.Unmarshal(content, s) == nil && protojson.Unmarshal(s.Line, s.line) == nil && s.line.GetId() == owner {
			all = append(all, s)
		}
	}
	return all
}

// sessionLine is what this session is on.
func (a *app) sessionLine() *factoryv1.SessionLine {
	name, worktree := placeOf(a.folder)
	line := &factoryv1.SessionLine{
		Id: a.disk.Owner(), Name: name, Worktree: worktree, Status: "Ready",
		HasRun: slices.ContainsFunc(a.ours, func(r *factoryv1.Run) bool { return !run.Ended(r) }),
	}
	if a.hears() == factoryv1.Listening_LISTENING_NOT {
		line.Status = "Claude is not listening"
	}
	for _, r := range a.ours {
		switch now := a.line(r); {
		case now.GetState() == factoryv1.RunState_RUN_STATE_WAITING:
			line.State, line.Status = now.GetState(), now.GetStatus()
			return line
		case now.GetState() == factoryv1.RunState_RUN_STATE_WORKING && line.GetState() != now.GetState():
			line.State, line.Status = now.GetState(), now.GetTitle()
		}
	}
	return line
}

// sessionLines are every session with a page, those that wait for the developer first. The lock is held.
func (a *app) sessionLines() []*factoryv1.SessionLine {
	here := a.sessionLine()
	here.Here = true
	all := []*factoryv1.SessionLine{here}
	for _, s := range a.neighbors {
		all = append(all, s.line)
	}
	slices.SortFunc(all, func(x, y *factoryv1.SessionLine) int {
		return cmp.Or(
			// Those without a run come last.
			cmp.Compare(uint32(x.GetState())-1, uint32(y.GetState())-1),
			cmp.Compare(x.GetName(), y.GetName()), cmp.Compare(x.GetWorktree(), y.GetWorktree()),
			cmp.Compare(x.GetId(), y.GetId()),
		)
	})
	return all
}

// placeOf names a folder: a worktree by its repository and itself, any other folder by itself.
func placeOf(folder string) (name, worktree string) {
	name = filepath.Base(folder)
	// In a worktree, .git is a file that leads to the repository.
	content, err := os.ReadFile(filepath.Join(folder, ".git"))
	if err != nil {
		return name, ""
	}
	target := filepath.ToSlash(strings.TrimSpace(strings.TrimPrefix(string(content), "gitdir:")))
	repository, _, found := strings.Cut(target, "/worktrees/")
	if !found {
		return name, ""
	}
	if strings.HasPrefix(filepath.Base(repository), ".") {
		repository = filepath.Dir(repository)
	}
	return strings.TrimSuffix(filepath.Base(repository), ".git"), name
}

// busy tells whether Claude has something to do that the page can no longer follow. The lock is held.
func (a *app) busy() bool {
	return slices.ContainsFunc(a.ours, func(r *factoryv1.Run) bool {
		return !run.Ended(r) && !r.GetQueued() && r.GetPause() == factoryv1.Pause_PAUSE_UNSPECIFIED
	})
}

func (a *app) giveAddress(w http.ResponseWriter, _ *http.Request) {
	_, _ = io.WriteString(w, a.site.url())
}

func (a *app) stopHere(http.ResponseWriter, *http.Request) { a.leave() }

// leave ends this session for the page and the others, and then its program. Claude stays in its terminal.
func (a *app) leave() {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.leaving = true
	_ = os.Remove(a.sessionPath(a.disk.Owner()))
	a.quit()
}

// askSession sends a request to another session, and gives its answer.
func (a *app) askSession(ctx context.Context, id, what string) (string, error) {
	gone := connect.NewError(connect.CodeUnavailable, errors.New("this session has ended"))
	a.mu.Lock()
	i := slices.IndexFunc(a.neighbors, func(s *sessionFile) bool { return s.line.GetId() == id })
	if i < 0 {
		a.mu.Unlock()
		return "", gone
	}
	at := a.neighbors[i].marker
	a.mu.Unlock()
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "http://"+at.Address+what, nil)
	if err != nil {
		return "", connect.NewError(connect.CodeInternal, err)
	}
	req.Header.Set("Authorization", "Bearer "+at.Secret)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return "", gone
	}
	defer func() { _ = res.Body.Close() }()
	content, err := io.ReadAll(res.Body)
	if err != nil {
		return "", gone
	}
	if res.StatusCode != http.StatusOK {
		return "", connect.NewError(connect.CodeUnavailable, fmt.Errorf("this session answered %s", res.Status))
	}
	return string(content), nil
}

func (h sessionHandler) OpenSession(
	ctx context.Context, req *connect.Request[factoryv1.OpenSessionRequest],
) (*connect.Response[factoryv1.OpenSessionResponse], error) {
	address, err := h.askSession(ctx, req.Msg.GetId(), "/open")
	return connect.NewResponse(&factoryv1.OpenSessionResponse{Address: address}), err
}

func (h sessionHandler) StopSession(
	ctx context.Context, req *connect.Request[factoryv1.StopSessionRequest],
) (*connect.Response[factoryv1.StopSessionResponse], error) {
	done := connect.NewResponse(&factoryv1.StopSessionResponse{})
	if req.Msg.GetId() == h.disk.Owner() {
		h.leave()
		return done, nil
	}
	if _, err := h.askSession(ctx, req.Msg.GetId(), "/stop"); err != nil {
		return nil, err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.meetOthers() {
		h.tell()
	}
	return done, nil
}
